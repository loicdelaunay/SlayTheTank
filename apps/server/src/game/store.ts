import type { RunState, RunStats, TankId } from '@angle-mort/engine';
import type { Db, Queryable } from '../db/db.ts';
import type { Collection, HistoryRun, LobbyState, Me, RunProgress, Visibility } from '../protocol.ts';
import { MAX_DIFFICULTY, TANK_IDS, type SeenKind } from './engine.ts';
import { progressOf } from './progress.ts';

export interface MemberRow {
  id: string;
  name: string;
  tank: TankId;
  ready: boolean;
}
export interface LobbyRow {
  code: string;
  visibility: Visibility;
  difficulty: number;
  maxPlayers: number;
  status: LobbyState['status'];
  hostId: string;
  members: MemberRow[];
  kicked: string[];
  runId: string | null;
  rev: number;
  playedMs: number;
  createdAt: Date;
  activeAt: Date;
}

/** Fin de partie d'un joueur, prête à enregistrer. */
export interface ResultRow {
  runId: string;
  userId: string;
  won: boolean;
  abandoned: boolean;
  difficulty: number;
  act: number;
  floor: number;
  durationSec: number;
  tank: TankId;
  players: { id: string; name: string; tank: TankId }[];
  deck: { id: string; up: boolean }[];
  relics: string[];
  stats: RunStats;
  killedBy: string | null;
  /** Expérience gagnée avec ce tank. */
  xp: number;
}
export interface Result {
  run: HistoryRun;
  /** Niveau de difficulté que cette victoire vient d'ouvrir. */
  unlocked?: number;
  /** Absent des parties d'avant l'expérience. */
  progress?: RunProgress;
}

interface HistoryDbRow {
  id: string | number | bigint;
  ended_at: Date;
  won: boolean;
  abandoned: boolean;
  difficulty: number;
  act: number;
  floor: number;
  duration_sec: number;
  tank: TankId;
  players: { id?: string; name: string; tank: TankId }[];
  deck: { id: string; up: boolean }[];
  relics: string[];
  stats: RunStats;
  killed_by: string | null;
  unlocked: number | null;
  progress: RunProgress | null;
}

const HISTORY_COLUMNS =
  'id, ended_at, won, abandoned, difficulty, act, floor, duration_sec, tank, players, deck, relics, stats, killed_by, unlocked, progress';

const toHistory = (r: HistoryDbRow): HistoryRun => ({
  id: String(r.id),
  endedAt: r.ended_at.toISOString(),
  won: r.won,
  abandoned: r.abandoned,
  difficulty: r.difficulty,
  act: r.act,
  floor: r.floor,
  durationSec: r.duration_sec,
  tank: r.tank,
  players: r.players.map(({ name, tank }) => ({ name, tank })), // l'id des coéquipiers reste en base
  deck: r.deck,
  relics: r.relics,
  stats: r.stats,
  ...(r.killed_by ? { killedBy: r.killed_by } : {}),
});
const toResult = (r: HistoryDbRow): Result => ({
  run: toHistory(r), ...(r.unlocked === null ? {} : { unlocked: r.unlocked }), ...(r.progress ? { progress: r.progress } : {}),
});

/** Pseudo laissé dans l'historique des autres quand un compte disparaît. */
export const ERASED_NAME = '—';

/** Salons, résultats et progression en base. */
export class GameStore {
  readonly #db: Db;
  constructor(db: Db) {
    this.#db = db;
  }

  /** Tous les salons, sans l'état des parties (lu à la demande : il est volumineux). */
  async loadLobbies(): Promise<LobbyRow[]> {
    const rows = await this.#db.query<{
      code: string; visibility: Visibility; difficulty: number; max_players: number; status: LobbyState['status']; host_id: string;
      members: MemberRow[]; kicked: string[]; run_id: string | null; rev: number; played_ms: number; created_at: Date; active_at: Date;
    }>(`SELECT code, visibility, difficulty, max_players, status, host_id, members, kicked, run_id, rev, played_ms, created_at, active_at FROM lobbies`);
    return rows.map((r) => ({
      code: r.code, visibility: r.visibility, difficulty: r.difficulty, maxPlayers: r.max_players, status: r.status, hostId: r.host_id,
      members: r.members, kicked: r.kicked, runId: r.run_id, rev: r.rev, playedMs: r.played_ms, createdAt: r.created_at, activeAt: r.active_at,
    }));
  }

  async loadState(code: string): Promise<{ state: RunState; rev: number } | null> {
    const [row] = await this.#db.query<{ run_state: RunState | null; rev: number }>('SELECT run_state, rev FROM lobbies WHERE code = $1', [code]);
    return row?.run_state ? { state: row.run_state, rev: row.rev } : null;
  }

  /** Écrit le salon ; `state` absent = l'état en base ne bouge pas, null = il est effacé. */
  async saveLobby(l: LobbyRow, state?: RunState | null): Promise<void> {
    const params = [
      l.code, l.visibility, l.difficulty, l.maxPlayers, l.status, l.hostId, JSON.stringify(l.members), JSON.stringify(l.kicked), l.runId, l.rev,
      l.playedMs, l.createdAt, l.activeAt,
    ];
    const withState = state !== undefined;
    if (withState) params.push(state === null ? null : JSON.stringify(state));
    await this.#db.query(
      `INSERT INTO lobbies (code, visibility, difficulty, max_players, status, host_id, members, kicked, run_id, rev, played_ms, created_at, active_at${withState ? ', run_state' : ''})
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12, $13${withState ? ', $14::json' : ''})
       ON CONFLICT (code) DO UPDATE SET visibility = EXCLUDED.visibility, difficulty = EXCLUDED.difficulty, max_players = EXCLUDED.max_players,
         status = EXCLUDED.status, host_id = EXCLUDED.host_id, members = EXCLUDED.members, kicked = EXCLUDED.kicked, run_id = EXCLUDED.run_id,
         rev = EXCLUDED.rev, played_ms = EXCLUDED.played_ms, active_at = EXCLUDED.active_at${withState ? ', run_state = EXCLUDED.run_state' : ''}`,
      params,
    );
  }

  async deleteLobby(code: string): Promise<void> {
    await this.#db.query('DELETE FROM lobbies WHERE code = $1', [code]);
  }

  /**
   * Enregistre des fins de partie : historique, statistiques, difficulté ouverte et expérience. Rejouable sans doublon : la ligne
   * d'historique, unique par joueur et par partie, commande tout le reste.
   */
  async recordResults(rows: ResultRow[]): Promise<Map<string, Result>> {
    return this.#db.tx(async (q) => {
      const out = new Map<string, Result>();
      for (const r of [...rows].sort((a, b) => (a.userId < b.userId ? -1 : 1))) {
        const inserted = await q.query(
          `INSERT INTO run_history (run_id, user_id, won, abandoned, difficulty, act, floor, duration_sec, tank, players, deck, relics, stats, killed_by)
           SELECT $1::text, u.id, $3::boolean, $4::boolean, $5::int, $6::int, $7::int, $8::int, $9::text, $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb, $14::text
             FROM users u WHERE u.id = $2
           ON CONFLICT (run_id, user_id) DO NOTHING RETURNING id`,
          [
            r.runId, r.userId, r.won, r.abandoned, r.difficulty, r.act, r.floor, r.durationSec, r.tank,
            JSON.stringify(r.players), JSON.stringify(r.deck), JSON.stringify(r.relics), JSON.stringify(r.stats), r.killedBy,
          ],
        );
        if (inserted.length) await this.#credit(q, r);
        const [row] = await q.query<HistoryDbRow>(`SELECT ${HISTORY_COLUMNS} FROM run_history WHERE run_id = $1 AND user_id = $2`, [r.runId, r.userId]);
        if (row) out.set(r.userId, toResult(row));
      }
      return out;
    });
  }

  /** Porte une fin de partie au compte du joueur, et note sur sa ligne d'historique ce qu'elle a ouvert. */
  async #credit(q: Queryable, r: ResultRow): Promise<void> {
    const [before] = await q.query<{ unlocked: number }>('SELECT unlocked FROM tank_progress WHERE user_id = $1 AND tank = $2', [r.userId, r.tank]);
    const opens = r.won ? Math.min(MAX_DIFFICULTY, r.difficulty + 1) : 0;
    // L'addition se fait en base et le total en revient : deux fins de partie simultanées ne s'effacent pas l'une l'autre.
    const [after] = await q.query<{ xp: number }>(
      `INSERT INTO tank_progress AS t (user_id, tank, runs, wins, best, unlocked, xp) VALUES ($1, $2, 1, $3, $4, $5, $6)
       ON CONFLICT (user_id, tank) DO UPDATE SET runs = t.runs + 1, wins = t.wins + EXCLUDED.wins, best = GREATEST(t.best, EXCLUDED.best),
         unlocked = GREATEST(t.unlocked, EXCLUDED.unlocked), xp = t.xp + EXCLUDED.xp
       RETURNING xp`,
      [r.userId, r.tank, r.won ? 1 : 0, r.won ? r.difficulty : -1, opens, r.xp],
    );
    if (!after) throw new Error('progression non enregistrée');
    await q.query('UPDATE run_history SET unlocked = $3, progress = $4::jsonb WHERE run_id = $1 AND user_id = $2', [
      r.runId, r.userId, opens > (before?.unlocked ?? 0) ? opens : null, JSON.stringify(progressOf(r.tank, after.xp - r.xp, after.xp)),
    ]);
  }

  async result(runId: string, userId: string): Promise<Result | null> {
    const [row] = await this.#db.query<HistoryDbRow>(`SELECT ${HISTORY_COLUMNS} FROM run_history WHERE run_id = $1 AND user_id = $2`, [runId, userId]);
    return row ? toResult(row) : null;
  }

  async history(userId: string, before: string | null, limit: number): Promise<HistoryRun[]> {
    return (await this.results(userId, before, limit)).map((r) => r.run);
  }

  /** L'historique avec ce que chaque partie a rapporté. */
  async results(userId: string, before: string | null, limit: number): Promise<Result[]> {
    const rows = await this.#db.query<HistoryDbRow>(
      `SELECT ${HISTORY_COLUMNS} FROM run_history WHERE user_id = $1 AND ($2::bigint IS NULL OR id < $2::bigint) ORDER BY id DESC LIMIT $3`,
      [userId, before, limit],
    );
    return rows.map(toResult);
  }

  /** Difficulté ouverte, difficulté gagnée et expérience, par tank. */
  async progress(userId: string): Promise<Pick<Me, 'unlocked' | 'best' | 'xp'>> {
    const rows = await this.#db.query<{ tank: TankId; unlocked: number; best: number; xp: number }>('SELECT tank, unlocked, best, xp FROM tank_progress WHERE user_id = $1', [userId]);
    const all = (n: number): Record<TankId, number> => ({ casemate: n, billard: n, rempart: n, demonteur: n });
    const out = { unlocked: all(0), best: all(-1), xp: all(0) };
    for (const { tank, unlocked, best, xp } of rows) {
      if (!TANK_IDS.includes(tank)) continue;
      out.unlocked[tank] = unlocked;
      out.best[tank] = best;
      out.xp[tank] = xp;
    }
    return out;
  }

  async addToCollection(userId: string, items: { kind: SeenKind; id: string }[]): Promise<void> {
    if (!items.length) return;
    await this.#db.query(
      `INSERT INTO collection_items (user_id, kind, item_id)
       SELECT u.id, i.kind, i.item_id FROM users u, unnest($2::text[], $3::text[]) AS i (kind, item_id) WHERE u.id = $1
       ON CONFLICT DO NOTHING`,
      [userId, items.map((i) => i.kind), items.map((i) => i.id)],
    );
  }

  async collection(userId: string): Promise<Collection> {
    const items = await this.#db.query<{ kind: SeenKind; item_id: string }>(
      'SELECT kind, item_id FROM collection_items WHERE user_id = $1 ORDER BY first_seen_at, item_id', [userId],
    );
    const of = (kind: SeenKind): string[] => items.filter((i) => i.kind === kind).map((i) => i.item_id);
    const none = () => ({ runs: 0, wins: 0, best: -1 });
    const tanks: Collection['tanks'] = { casemate: none(), billard: none(), rempart: none(), demonteur: none() };
    const progress = await this.#db.query<{ tank: TankId; runs: number; wins: number; best: number }>(
      'SELECT tank, runs, wins, best FROM tank_progress WHERE user_id = $1', [userId],
    );
    for (const { tank, runs, wins, best } of progress) if (TANK_IDS.includes(tank)) tanks[tank] = { runs, wins, best };
    return { cards: of('card'), relics: of('relic'), enemies: of('enemy'), potions: of('potion'), tanks };
  }
}
