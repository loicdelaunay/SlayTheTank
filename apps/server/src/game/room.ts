import { randomBytes, randomUUID } from 'node:crypto';
import { lockedIds, type Action, type ApplyResult, type GameEvent, type RunState, type TankId } from '@angle-mort/engine';
import type { Config } from '../config.ts';
import { AppError, safeError } from '../errors.ts';
import type { Logger } from '../log.ts';
import { WS_CLOSE, type AwayVote, type CursorAt, type LobbyState, type PublicLobby, type ServerMsg, type SignalId, type Visibility } from '../protocol.ts';
import { discover, engineErrorCode, eventsFor, isAwaited, isOver, viewOf, type GameEngine, type Seen, type SeenKind } from './engine.ts';
import { runXp } from './progress.ts';
import type { GameStore, LobbyRow, MemberRow, Result, ResultRow } from './store.ts';

/** Une connexion WebSocket authentifiée, vue par les salons. */
export interface Conn {
  readonly userId: string;
  room: Room | null;
  /** Dernier numéro d'action accepté sur cette connexion. */
  lastSeq: number;
  send(msg: ServerMsg): void;
  close(code: number, reason: string): void;
}

export interface RoomDeps {
  cfg: Pick<Config, 'awayVoteAfterMs' | 'idleAfterMs' | 'waitingTtlMs' | 'playingTtlMs' | 'saveDelayMs' | 'unloadAfterMs'>;
  engine: GameEngine;
  store: GameStore;
  log: Logger;
  /** Le joueur n'est plus membre du salon. */
  released(userId: string, room: Room): void;
  /** Le salon n'existe plus. */
  gone(room: Room): void;
}

interface Member extends MemberRow {
  conn: Conn | null;
  awaySince: number;
  awayTimer: NodeJS.Timeout | undefined;
  /** Dernier geste, ou moment où la partie s'est mise à l'attendre pour autre chose. */
  quietSince: number;
  /** Connecté mais inactif depuis trop longtemps : tenu pour absent jusqu'à son prochain geste. */
  idle: boolean;
  hover: { card: string | null; target: string | null };
  hoverTimer: NodeJS.Timeout | undefined;
  cursor: CursorAt | null;
  cursorTimer: NodeJS.Timeout | undefined;
  seen: Seen;
}

/** Au-delà, un silence compte comme une pause dans la durée de partie. */
const IDLE_CAP_MS = 5 * 60_000;
const HOVER_EVERY_MS = 60;
const CURSOR_EVERY_MS = 40;
const RECORD_RETRY_MS = [0, 200, 1_000];

/** Ce que la partie demande aux joueurs en ce moment : change à chaque tour et à chaque salle. */
const stepOf = (s: RunState): string => [s.act, s.floor, s.phase, s.combat?.turn].join();
const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const newMember = (m: MemberRow): Member => ({
  ...m, conn: null, awaySince: Date.now(), awayTimer: undefined, quietSince: Date.now(), idle: false, hover: { card: null, target: null }, hoverTimer: undefined, cursor: null, cursorTimer: undefined,
  seen: { card: new Set(), relic: new Set(), enemy: new Set(), potion: new Set() },
});

/**
 * Un salon et, une fois lancé, sa partie. La mémoire fait foi ; la base en est un miroir écrit avec un
 * court regroupement. Toute opération passe par `exec`, qui les exécute une par une dans l'ordre d'arrivée.
 */
export class Room {
  readonly code: string;
  visibility: Visibility;
  difficulty: number;
  maxPlayers: number;
  status: LobbyState['status'];
  hostId: string;
  closed = false;

  readonly #d: RoomDeps;
  readonly #createdAt: Date;
  #members: Member[];
  #kicked: Set<string>;
  #runId: string | null;
  #state: RunState | null = null;
  #rev: number;
  #playedMs: number;
  #activeAt: number;
  #lastActionAt = Date.now();
  /** Fins de partie calculées mais pas encore en base. */
  #unrecorded: ResultRow[] | null = null;
  /** Fins de partie de joueurs déjà partis, que la base a refusées : elles suivent le prochain enregistrement. */
  #late: ResultRow[] = [];
  #results = new Map<string, Result>();
  #yes = new Map<string, Set<string>>();
  #votesSent = '[]';

  #queue: Promise<unknown> = Promise.resolve();
  #dirty: 'no' | 'lobby' | 'state' = 'no';
  #discovered = new Map<string, { kind: SeenKind; id: string }[]>();
  #saveTimer: NodeJS.Timeout | undefined;
  #saving: Promise<void> | null = null;
  #saveFailures = 0;

  constructor(row: LobbyRow, deps: RoomDeps) {
    this.#d = deps;
    this.code = row.code;
    this.visibility = row.visibility;
    this.difficulty = row.difficulty;
    this.maxPlayers = row.maxPlayers;
    this.status = row.status;
    this.hostId = row.hostId;
    // Après un redémarrage, personne n'est là : « prêt » se redemande, comme après une coupure.
    this.#members = row.members.map((m) => newMember({ ...m, ready: m.ready && row.status !== 'waiting' }));
    this.#kicked = new Set(row.kicked);
    this.#runId = row.runId;
    this.#rev = row.rev;
    this.#playedMs = row.playedMs;
    this.#createdAt = row.createdAt;
    this.#activeAt = row.activeAt.getTime();
  }

  get memberIds(): string[] {
    return this.#members.map((m) => m.id);
  }
  /** Ce joueur peut-il partir sans prévenir ? Oui si la partie est finie, ou s'il n'est plus devant ce salon d'attente. */
  canSlipAway(userId: string): boolean {
    if (this.status !== 'waiting') return this.status === 'ended';
    return this.#members.length === 1 || !this.#member(userId)?.conn;
  }
  get occupied(): boolean {
    return this.#members.some((m) => m.conn);
  }
  get createdAt(): number {
    return this.#createdAt.getTime();
  }

  /** File d'attente du salon : `op` démarre quand tout ce qui précède est terminé. */
  exec<T>(op: () => T | Promise<T>): Promise<T> {
    const run = this.#queue.then(op);
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** Comme `exec`, pour une opération que personne n'attend (minuteries). */
  #later(op: () => void | Promise<void>): void {
    this.exec(op).catch((err: unknown) => this.#d.log.error({ err: safeError(err), run: this.#runId }, 'opération de salon en échec'));
  }

  // ─── Salon ──────────────────────────────────────────────────────────────────────────────────────
  /** Lève si ce joueur ne peut pas entrer (ni n'est déjà dedans). */
  checkEntry(userId: string): void {
    if (this.closed) throw new AppError('not-found');
    if (this.#member(userId)) return;
    if (this.#kicked.has(userId)) throw new AppError('forbidden');
    if (this.status !== 'waiting') throw new AppError('lobby-started');
    if (this.#members.length >= this.maxPlayers) throw new AppError('lobby-full');
  }

  /** Ajoute un joueur (ou met à jour son tank s'il est déjà là). Synchrone : aucun autre ne peut s'intercaler. */
  add(user: { id: string; name: string }, tank: TankId | undefined): void {
    this.checkEntry(user.id);
    const known = this.#member(user.id);
    if (known) {
      if (tank && this.status === 'waiting' && known.tank !== tank) {
        known.tank = tank;
        this.#lobbyChanged();
      }
      return;
    }
    this.#members.push(newMember({ id: user.id, name: user.name, tank: tank ?? 'casemate', ready: false }));
    this.#lobbyChanged();
  }

  rename(userId: string, name: string): void {
    const m = this.#member(userId);
    if (!m || m.name === name) return;
    m.name = name;
    this.#lobbyChanged();
  }

  async setTank(userId: string, tank: TankId): Promise<void> {
    const m = this.#need(userId);
    this.#needWaiting();
    m.tank = tank;
    if (userId === this.hostId) await this.#clampDifficulty();
    this.#lobbyChanged();
  }

  setReady(userId: string, on: boolean): void {
    const m = this.#need(userId);
    if (this.status === 'playing') return; // la partie vient de partir : rien à refuser
    this.#needWaiting();
    if (m.ready === on) return;
    m.ready = on;
    this.#lobbyChanged();
  }

  async configure(userId: string, c: { difficulty?: number; visibility?: Visibility; maxPlayers?: number }): Promise<void> {
    this.#needHost(userId);
    this.#needWaiting();
    if (c.maxPlayers !== undefined && c.maxPlayers < this.#members.length) throw new AppError('bad-request');
    if (c.difficulty !== undefined && c.difficulty > (await this.#hostLimit())) throw new AppError('difficulty-locked');
    this.difficulty = c.difficulty ?? this.difficulty;
    this.visibility = c.visibility ?? this.visibility;
    this.maxPlayers = c.maxPlayers ?? this.maxPlayers;
    this.#lobbyChanged();
  }

  async kick(userId: string, targetId: string): Promise<void> {
    this.#needHost(userId);
    this.#needWaiting();
    if (targetId === userId) throw new AppError('bad-request');
    const target = this.#member(targetId);
    if (!target) throw new AppError('not-found');
    this.#kicked.add(targetId);
    target.conn?.send({ m: 'error', code: 'forbidden' });
    this.#drop(target);
    this.#lobbyChanged();
  }

  async start(userId: string): Promise<void> {
    this.#needHost(userId);
    if (this.status === 'playing') return this.sync(this.#need(userId)); // double clic, ou solo déjà lancé
    this.#needWaiting();
    if (this.#members.some((m) => !m.ready && m.id !== userId)) throw new AppError('not-ready');
    if (this.difficulty > (await this.#hostLimit())) throw new AppError('difficulty-locked');
    // Lu au départ de chaque partie : ce que la précédente vient de débloquer compte déjà.
    const players = await Promise.all(this.#members.map(async ({ id, name, tank }) => ({ id, name, tank, locked: lockedIds((await this.#d.store.progress(id)).xp) })));
    const result = this.#d.engine.createRun({ seed: randomBytes(16).toString('hex'), difficulty: this.difficulty, players });
    this.#runId = randomUUID();
    this.#rev = 0;
    this.#playedMs = 0;
    this.#lastActionAt = Date.now();
    this.#results.clear();
    this.#yes.clear();
    this.status = 'playing';
    this.#lobbyChanged();
    this.#apply(result);
  }

  /** Quitte le salon ; en pleine partie, c'est un abandon. */
  async leave(userId: string, record = true): Promise<void> {
    const m = this.#member(userId);
    if (!m) return;
    if (this.status !== 'playing') {
      this.#drop(m);
      return this.#afterDeparture();
    }
    let row: ResultRow | null = null;
    let rest: ApplyResult | null = null;
    try {
      const state = await this.#load();
      if (record) row = this.#resultRow(state, userId, !isOver(state));
      if (this.#members.length > 1) rest = this.#d.engine.removePlayer(state, userId);
    } catch (err) {
      // Une partie illisible ne doit retenir personne.
      this.#d.log.error({ err: safeError(err), run: this.#runId }, 'abandon sans état de partie');
    }
    const conn = m.conn;
    this.#drop(m);
    if (rest) this.#apply(rest);
    await this.#afterDeparture();
    if (rest && isOver(rest.state)) await this.#finish();
    if (!row) return;
    const results = await this.#record([row]);
    const result = results?.get(userId);
    if (result) conn?.send({ m: 'result', ...result });
    if (results) return;
    this.#late.push(row);
    this.#save('lobby');
  }

  async again(userId: string): Promise<void> {
    this.#need(userId);
    if (this.status === 'waiting') return this.sync(this.#need(userId)); // un autre l'a déjà demandé
    if (this.status !== 'ended') throw new AppError('lobby-started');
    await this.#recordPending();
    if (this.#unrecorded) throw new AppError('server-error');
    this.status = 'waiting';
    this.#runId = null;
    this.#state = null;
    this.#rev = 0;
    this.#results.clear();
    for (const m of [...this.#members]) {
      // Parti depuis un moment sans quitter le salon : on ne l'attend pas, il pourra revenir par le lien.
      if (!m.conn && Date.now() - m.awaySince >= this.#d.cfg.awayVoteAfterMs) this.#drop(m);
      m.ready = false;
      m.seen = newMember(m).seen;
    }
    await this.#electHost();
    await this.#clampDifficulty();
    this.#lobbyChanged();
    this.#save('state');
  }

  // ─── Connexions ─────────────────────────────────────────────────────────────────────────────────
  async attach(conn: Conn): Promise<void> {
    if (this.closed) throw new AppError('not-found');
    const m = this.#member(conn.userId);
    if (!m) throw new AppError('forbidden');
    if (m.conn && m.conn !== conn) {
      const old = m.conn;
      old.room = null;
      old.send({ m: 'replaced' });
      old.close(WS_CLOSE.replaced, 'replaced');
    }
    m.conn = conn;
    m.quietSince = Date.now();
    m.idle = false;
    conn.room = this;
    clearTimeout(m.awayTimer);
    m.awayTimer = undefined;
    this.#touch();
    for (const other of this.#members) this.#armAway(other);
    await this.#electHost();
    this.#broadcastLobby(m);
    await this.sync(m);
    this.#refreshVotes();
    if (this.status === 'playing' && this.#state && isOver(this.#state)) await this.#finish(); // arrêt du serveur juste avant la fin
    else await this.#recordPending();
  }

  detach(conn: Conn): void {
    conn.room = null;
    const m = this.#members.find((x) => x.conn === conn);
    if (!m) return;
    this.#touch();
    m.conn = null;
    m.awaySince = m.idle ? m.quietSince : Date.now();
    m.idle = false;
    if (this.status === 'waiting') m.ready = false;
    if (m.hover.card || m.hover.target) this.hover(m.id, null, null);
    if (m.cursor) this.cursor(m.id, null);
    this.#armAway(m);
    this.#lobbyChanged();
    this.#settleVotes();
  }

  /** Renvoie tout à un joueur : salon, état complet, votes, résultat. */
  async sync(who: Member | string): Promise<void> {
    const m = typeof who === 'string' ? this.#need(who) : who;
    if (!m.conn) return;
    m.conn.send({ m: 'lobby', lobby: this.view() });
    if (this.status === 'waiting') return;
    const state = await this.#load();
    m.conn?.send({ m: 'state', rev: this.#rev, view: viewOf(this.#d.engine, state, m.id), events: [], full: true });
    m.conn?.send({ m: 'awayVote', votes: this.#votes() });
    if (this.status !== 'ended' || this.#unrecorded || !this.#runId) return;
    const result = this.#results.get(m.id) ?? (await this.#d.store.result(this.#runId, m.id));
    if (result) m.conn?.send({ m: 'result', ...result });
  }

  // ─── Partie ─────────────────────────────────────────────────────────────────────────────────────
  async act(conn: Conn, seq: number, action: Action): Promise<void> {
    this.#stir(this.#need(conn.userId));
    const reject = (code: string): void => conn.send({ m: 'reject', seq, code });
    if (seq <= conn.lastSeq) return reject('bad-request');
    conn.lastSeq = seq;
    if (this.status !== 'playing') return reject('bad-phase');
    let result: ApplyResult;
    try {
      const state = await this.#load();
      if (isOver(state)) return reject('bad-phase');
      result = this.#d.engine.applyAction(state, conn.userId, action);
    } catch (err) {
      const code = engineErrorCode(err);
      if (!code) this.#d.log.error({ err: safeError(err), run: this.#runId, action: action.t }, 'le moteur a échoué sur une action');
      return reject(code ?? 'server-error');
    }
    this.#apply(result, conn.userId);
    conn.send({ m: 'ack', seq }); // après l'état : à sa réception, la vue du client est à jour
    if (isOver(result.state)) await this.#finish();
  }

  voteAway(userId: string, target: string): void {
    this.#stir(this.#need(userId));
    if (!this.#votes().some((v) => v.target === target)) throw new AppError('bad-request');
    let yes = this.#yes.get(target);
    if (!yes) this.#yes.set(target, (yes = new Set()));
    yes.add(userId);
    this.#settleVotes();
  }

  signal(userId: string, id: SignalId, target: string | undefined): void {
    this.#stir(this.#need(userId));
    const known = target !== undefined && this.#isTarget(target);
    this.#broadcast({ m: 'signal', from: userId, id, ...(known ? { target } : {}) });
  }

  /** Montre aux alliés la carte envisagée ; les envois sont espacés, le dernier état part toujours. */
  hover(userId: string, card: string | null, target: string | null): void {
    const m = this.#member(userId);
    if (!m || this.#members.length < 2) return;
    if (card || target) this.#stir(m); // tout reposer peut être automatique, en fin de tour
    const hand = this.#state?.combat?.players.find((c) => c.playerId === userId)?.hand;
    m.hover = { card: card && hand?.some((c) => c.uid === card) ? card : null, target: target && this.#isTarget(target) ? target : null };
    if (m.hoverTimer) return;
    const flush = (): void => {
      const { card: c, target: t } = m.hover;
      for (const other of this.#members) if (other !== m) other.conn?.send({ m: 'hover', from: m.id, card: c, target: t });
      const sent = m.hover;
      m.hoverTimer = setTimeout(() => {
        m.hoverTimer = undefined;
        if (m.hover !== sent && !this.closed) flush();
      }, HOVER_EVERY_MS).unref();
    };
    flush();
  }

  /** Relaie le curseur aux alliés, au plus toutes les 40 ms ; la dernière position part toujours. */
  cursor(userId: string, at: CursorAt | null): void {
    const m = this.#member(userId);
    if (!m || this.#members.length < 2 || this.status !== 'playing') return;
    if (at) this.#stir(m);
    m.cursor = at;
    if (m.cursorTimer) return;
    const flush = (): void => {
      const sent = m.cursor;
      for (const other of this.#members) if (other !== m) other.conn?.send({ m: 'cursor', from: m.id, at: sent });
      m.cursorTimer = setTimeout(() => {
        m.cursorTimer = undefined;
        if (m.cursor !== sent && !this.closed) flush();
      }, CURSOR_EVERY_MS).unref();
    };
    flush();
  }

  // ─── Vues ───────────────────────────────────────────────────────────────────────────────────────
  view(): LobbyState {
    const now = Date.now();
    return {
      code: this.code,
      visibility: this.visibility,
      difficulty: this.difficulty,
      maxPlayers: this.maxPlayers,
      status: this.status,
      players: this.#members.map((m) => {
        const connected = !!m.conn && !m.idle;
        const awayMs = connected ? 0 : Math.max(1, now - (m.conn ? m.quietSince : m.awaySince));
        return { id: m.id, name: m.name, tank: m.tank, ready: m.ready, connected, awayMs, host: m.id === this.hostId };
      }),
    };
  }

  /** Fiche de la liste publique, ou null si le salon n'a pas à y figurer. */
  listing(): PublicLobby | null {
    if (this.closed || this.visibility !== 'public' || this.status !== 'waiting' || !this.occupied || this.#members.length >= this.maxPlayers) return null;
    return {
      code: this.code,
      host: this.#member(this.hostId)?.name ?? '',
      players: this.#members.map(({ name, tank }) => ({ name, tank })),
      maxPlayers: this.maxPlayers,
      difficulty: this.difficulty,
    };
  }

  // ─── Entretien ──────────────────────────────────────────────────────────────────────────────────
  /** Appelé régulièrement : ferme les salons oubliés, sort de la mémoire les parties sans joueur. */
  async upkeep(now = Date.now()): Promise<void> {
    if (this.closed) return;
    if (this.occupied) {
      this.#spotIdle(now);
      return this.#recordPending();
    }
    const idle = now - this.#activeAt;
    if (idle > (this.status === 'playing' ? this.#d.cfg.playingTtlMs : this.#d.cfg.waitingTtlMs)) return this.#expire();
    if (this.#state && !this.#unrecorded && this.#dirty === 'no' && !this.#saving && idle > this.#d.cfg.unloadAfterMs) {
      this.#state = null;
      this.#results.clear();
    }
  }

  /** Ferme le salon tout de suite (création avortée). */
  discard(): void {
    for (const m of [...this.#members]) this.#drop(m);
    this.#close();
  }

  /** Écrit tout ce qui attend. Renvoie faux si la base a refusé. */
  async flush(): Promise<boolean> {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
    while (this.#dirty !== 'no' || this.#saving) {
      if (this.#saving) await this.#saving;
      else await (this.#saving = this.#write().finally(() => (this.#saving = null)));
      if (this.#saveFailures) return false;
    }
    return true;
  }

  // ─── Rouages ────────────────────────────────────────────────────────────────────────────────────
  #member(id: string): Member | undefined {
    return this.#members.find((m) => m.id === id);
  }
  #need(id: string): Member {
    const m = this.#member(id);
    if (!m) throw new AppError('forbidden');
    return m;
  }
  #needHost(id: string): void {
    this.#need(id);
    if (id !== this.hostId) throw new AppError('not-host');
  }
  #needWaiting(): void {
    if (this.status !== 'waiting') throw new AppError('lobby-started');
  }

  #isTarget(id: string): boolean {
    if (this.#member(id)) return true;
    const c = this.#state?.combat;
    return !!c && (c.enemies.some((e) => e.id === id) || c.players.some((p) => p.unit.id === id));
  }

  #broadcast(msg: ServerMsg): void {
    for (const m of this.#members) m.conn?.send(msg);
  }
  #broadcastLobby(except?: Member): void {
    const lobby = this.view();
    for (const m of this.#members) if (m !== except) m.conn?.send({ m: 'lobby', lobby });
  }
  #lobbyChanged(): void {
    this.#broadcastLobby();
    this.#save('lobby');
  }
  #touch(): void {
    this.#activeAt = Date.now();
    this.#save('lobby');
  }

  /** Ce joueur vient de faire un geste (les battements automatiques n'en sont pas) : il est bien là. */
  #stir(m: Member): void {
    m.quietSince = Date.now();
    if (!m.idle) return;
    m.idle = false;
    this.#broadcastLobby();
    this.#refreshVotes();
  }

  /** Un onglet laissé ouvert ne doit pas bloquer les autres : attendu trop longtemps sans un geste, son joueur compte comme absent. */
  #spotIdle(now: number): void {
    const state = this.#state;
    if (this.status !== 'playing' || !state || this.#members.length < 2) return;
    const asleep = this.#members.filter((m) => m.conn && !m.idle && now - m.quietSince >= this.#d.cfg.idleAfterMs && isAwaited(state, m.id));
    if (!asleep.length) return;
    for (const m of asleep) m.idle = true;
    this.#broadcastLobby();
    this.#settleVotes();
  }

  #drop(m: Member): void {
    clearTimeout(m.awayTimer);
    clearTimeout(m.hoverTimer);
    clearTimeout(m.cursorTimer);
    this.#members = this.#members.filter((x) => x !== m);
    this.#yes.delete(m.id);
    for (const yes of this.#yes.values()) yes.delete(m.id);
    if (m.conn) m.conn.room = null;
    m.conn = null;
    this.#d.released(m.id, this);
  }

  async #afterDeparture(): Promise<void> {
    if (!this.#members.length) return this.#close();
    await this.#electHost();
    this.#lobbyChanged();
    this.#settleVotes();
  }

  #close(): void {
    this.closed = true;
    this.#state = null;
    this.#late.push(...(this.#unrecorded ?? []));
    this.#unrecorded = null;
    this.#save('lobby');
    this.#d.gone(this);
  }

  /** L'hôte parti, ou absent trop longtemps avant le départ, passe la main au plus ancien joueur présent. */
  async #electHost(): Promise<boolean> {
    const host = this.#member(this.hostId);
    const stale = host && !host.conn && this.status === 'waiting' && Date.now() - host.awaySince >= this.#d.cfg.awayVoteAfterMs;
    if (host && !stale) return false;
    const next = this.#members.find((m) => m.conn) ?? host ?? this.#members[0];
    if (!next || next.id === this.hostId) return false;
    this.hostId = next.id;
    if (this.status === 'waiting') await this.#clampDifficulty();
    return true;
  }

  async #hostLimit(): Promise<number> {
    const host = this.#need(this.hostId);
    return (await this.#d.store.progress(host.id)).unlocked[host.tank];
  }
  /** La difficulté suit ce que l'hôte a ouvert avec son tank. */
  async #clampDifficulty(): Promise<void> {
    if (this.difficulty > 0) this.difficulty = Math.min(this.difficulty, await this.#hostLimit());
  }

  #armAway(m: Member): void {
    if (m.conn || m.awayTimer) return;
    const wait = Math.max(0, m.awaySince + this.#d.cfg.awayVoteAfterMs - Date.now()) + 5;
    m.awayTimer = setTimeout(() => {
      this.#later(async () => {
        if (m.conn || this.closed || !this.#members.includes(m)) return;
        if (await this.#electHost()) this.#lobbyChanged();
        this.#refreshVotes();
      });
    }, wait).unref();
  }

  /** État de la partie, relu en base s'il a quitté la mémoire. */
  async #load(): Promise<RunState> {
    if (this.#state) return this.#state;
    const row = await this.#d.store.loadState(this.code);
    if (!row) throw new Error('état de partie introuvable');
    this.#rev = row.rev;
    this.#lastActionAt = Date.now();
    return (this.#state = row.state);
  }

  #apply(result: ApplyResult, by?: string): void {
    const now = Date.now();
    this.#playedMs += Math.min(now - this.#lastActionAt, IDLE_CAP_MS);
    this.#lastActionAt = now;
    this.#activeAt = now;
    const before = this.#state;
    this.#state = result.state;
    this.#rev++;
    const newStep = !before || stepOf(before) !== stepOf(result.state);
    for (const m of this.#members) {
      if (!m.idle && (newStep || !isAwaited(before, m.id))) m.quietSince = now; // rien ne l'attendait encore : son délai part d'ici
      const fresh = discover(result.state, m.id, m.seen);
      if (fresh.length) this.#discovered.set(m.id, [...(this.#discovered.get(m.id) ?? []), ...fresh]);
      if (m.conn) this.#sendState(m, result.state, result.events, by);
    }
    this.#save('state');
    this.#refreshVotes();
  }

  #sendState(m: Member, state: RunState, events: GameEvent[], by: string | undefined): void {
    m.conn?.send({
      m: 'state', rev: this.#rev, view: viewOf(this.#d.engine, state, m.id), events: eventsFor(events, m.id), ...(by ? { by } : {}),
    });
  }

  // ─── Votes d'absence ────────────────────────────────────────────────────────────────────────────
  /** Absents (coupés ou inactifs) que la partie attend et contre qui on peut voter. Majorité des présents ; à deux, le présent suffit. */
  #votes(): AwayVote[] {
    const state = this.#state;
    if (this.status !== 'playing' || !state) return [];
    const present = this.#members.filter((m) => m.conn && !m.idle);
    if (!present.length) return [];
    const needed = Math.floor(present.length / 2) + 1;
    const limit = Date.now() - this.#d.cfg.awayVoteAfterMs;
    return this.#members
      .filter((m) => (m.conn ? m.idle : m.awaySince <= limit) && isAwaited(state, m.id))
      .map((m) => ({ target: m.id, yes: present.filter((p) => this.#yes.get(m.id)?.has(p.id)).map((p) => p.id), needed }));
  }

  #refreshVotes(): AwayVote[] {
    const votes = this.#votes();
    for (const target of this.#yes.keys()) if (!votes.some((v) => v.target === target)) this.#yes.delete(target);
    const key = JSON.stringify(votes);
    if (key !== this.#votesSent) {
      this.#votesSent = key;
      this.#broadcast({ m: 'awayVote', votes });
    }
    return votes;
  }

  /** Applique les votes qui ont atteint la majorité (un vote de plus, ou un votant de moins). */
  #settleVotes(): void {
    for (let votes = this.#refreshVotes(); ; votes = this.#refreshVotes()) {
      const passed = votes.find((v) => v.yes.length >= v.needed);
      if (!passed || !this.#state) return;
      this.#yes.delete(passed.target);
      try {
        const result = this.#d.engine.forceReady(this.#state, passed.target);
        this.#apply(result);
        if (isOver(result.state)) return this.#later(() => this.#finish());
      } catch (err) {
        this.#d.log.error({ err: safeError(err), run: this.#runId }, 'le moteur a échoué sur un tour forcé');
        for (const id of passed.yes) this.#member(id)?.conn?.send({ m: 'error', code: 'server-error' });
      }
    }
  }

  // ─── Fin de partie ──────────────────────────────────────────────────────────────────────────────
  #resultRow(s: RunState, userId: string, abandoned: boolean): ResultRow | null {
    const p = s.players.find((x) => x.id === userId);
    if (!p || !this.#runId) return null;
    const won = !abandoned && s.phase === 'victory';
    return {
      runId: this.#runId, userId, won, abandoned, difficulty: s.difficulty, act: s.act, floor: s.floor, durationSec: Math.round(this.#playedMs / 1000), tank: p.tank,
      players: s.players.map(({ id, name, tank }) => ({ id, name, tank })),
      deck: p.deck.map(({ id, up }) => ({ id, up })),
      relics: p.relics.map((r) => r.id),
      stats: p.stats,
      killedBy: won || abandoned ? null : (s.combat?.encounter ?? s.seenEncounters.at(-1) ?? null),
      xp: runXp(s, p, { won, abandoned }),
    };
  }

  async #finish(): Promise<void> {
    const state = this.#state;
    if (this.status !== 'playing' || !state) return;
    this.#unrecorded = this.#members.map((m) => this.#resultRow(state, m.id, false)).filter((r) => r !== null);
    this.status = 'ended';
    for (const m of this.#members) m.idle = false;
    this.#lobbyChanged();
    await this.#recordPending();
  }

  async #recordPending(): Promise<void> {
    if (!this.#unrecorded) return;
    const results = await this.#record(this.#unrecorded);
    if (!results) return; // nouvel essai au prochain entretien
    this.#unrecorded = null;
    this.#results = results;
    for (const m of this.#members) {
      const result = results.get(m.id);
      if (result) m.conn?.send({ m: 'result', ...result });
    }
    this.#save('lobby');
  }

  /**
   * Écrit des fins de partie dans l'historique. Le salon passe d'abord : coupé entre les deux, le serveur doit retrouver une partie
   * finie à conclure, ou déjà quittée, jamais une partie en cours dont le résultat est déjà écrit (il ne s'écrit qu'une fois).
   */
  async #record(rows: ResultRow[]): Promise<Map<string, Result> | null> {
    for (const wait of RECORD_RETRY_MS) {
      if (wait) await sleep(wait);
      if (!(await this.flush())) continue;
      try {
        return await this.#d.store.recordResults(rows);
      } catch (err) {
        this.#d.log.error({ err: safeError(err), run: this.#runId }, 'fin de partie non enregistrée');
      }
    }
    return null;
  }

  async #expire(): Promise<void> {
    if (this.status === 'playing') {
      try {
        const state = await this.#load();
        const over = isOver(state);
        const rows = this.#members.map((m) => this.#resultRow(state, m.id, !over)).filter((r) => r !== null);
        if (!(await this.#record(rows))) return;
      } catch (err) {
        this.#d.log.error({ err: safeError(err), run: this.#runId }, 'partie expirée illisible, supprimée sans historique');
      }
    } else {
      await this.#recordPending();
      if (this.#unrecorded) return;
    }
    this.discard();
  }

  // ─── Enregistrement ─────────────────────────────────────────────────────────────────────────────
  #save(what: 'lobby' | 'state'): void {
    if (this.#dirty !== 'state') this.#dirty = what;
    if (this.#saveTimer || this.#saving) return;
    const wait = this.#saveFailures ? Math.min(30_000, 1_000 * 2 ** this.#saveFailures) : this.#d.cfg.saveDelayMs;
    this.#saveTimer = setTimeout(() => void this.flush(), wait);
  }

  async #write(): Promise<void> {
    const what = this.#dirty;
    const discovered = this.#discovered;
    this.#dirty = 'no';
    this.#discovered = new Map();
    try {
      if (this.#late.length) {
        await this.#d.store.recordResults(this.#late);
        this.#late = [];
      }
      if (this.closed) await this.#d.store.deleteLobby(this.code);
      else {
        const row: LobbyRow = {
          code: this.code, visibility: this.visibility, difficulty: this.difficulty, maxPlayers: this.maxPlayers,
          // Tant que les résultats ne sont pas en base, un redémarrage doit retrouver une partie à conclure.
          status: this.#unrecorded ? 'playing' : this.status,
          hostId: this.hostId, members: this.#members.map(({ id, name, tank, ready }) => ({ id, name, tank, ready })), kicked: [...this.#kicked],
          runId: this.#runId, rev: this.#rev, playedMs: this.#playedMs, createdAt: this.#createdAt, activeAt: new Date(this.#activeAt),
        };
        await this.#d.store.saveLobby(row, what === 'state' ? this.#state : undefined);
      }
      for (const [userId, items] of discovered) await this.#d.store.addToCollection(userId, items);
      this.#saveFailures = 0;
    } catch (err) {
      this.#saveFailures++;
      this.#d.log.error({ err: safeError(err), code: (err as { code?: unknown }).code, attempt: this.#saveFailures }, 'salon non enregistré, nouvel essai');
      for (const [userId, items] of discovered) this.#discovered.set(userId, [...items, ...(this.#discovered.get(userId) ?? [])]);
      this.#dirty = what === 'state' ? 'state' : this.#dirty === 'no' ? what : this.#dirty;
      clearTimeout(this.#saveTimer);
      this.#saveTimer = setTimeout(() => void this.flush(), Math.min(30_000, 1_000 * 2 ** this.#saveFailures));
    }
  }
}
