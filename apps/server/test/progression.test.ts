import { LEVEL_XP, levelForXp, lockedIds, TRACKS, xpForRun, type PlayerRun, type RunState, type RunView, type TankId } from '@angle-mort/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/password.ts';
import type { Db } from '../src/db/db.ts';
import { migrate, MIGRATIONS } from '../src/db/migrations.ts';
import { GameStore, type ResultRow } from '../src/game/store.ts';
import type { Collection, HistoryRun, Me, RunProgress } from '../src/protocol.ts';
import { fakeEngine } from './fake-engine.ts';
import { Client, openTestDb, PASSWORD, pause, startCoop, startServer, type TestServer } from './harness.ts';

let server: TestServer;
beforeAll(async () => void (server = await startServer()));
afterAll(() => server.stop());

/** Une partie complète du moteur de test : trois salles, dont une élite et un boss. */
const winXp = (difficulty = 0): number => xpForRun({ floors: 3, elites: 1, bosses: 1, won: true, difficulty });
const roomsXp = (floors: number, elites = 0): number => xpForRun({ floors, elites, bosses: 0, won: false, difficulty: 0 });
const meOf = async (c: Client): Promise<Me> => (await c.get<{ me: Me }>('/me')).body.me;
const seat = (v: RunView, c: Client): PlayerRun => v.players.find((p) => p.id === c.me.id)!;
/** Tout ce que donnent les niveaux 2 à `level` d'un tank. */
const gained = (tank: TankId, level: number, from = 1): Pick<RunProgress, 'cards' | 'relics'> => {
  const steps = TRACKS[tank].filter((s) => s.level > from && s.level <= level);
  return { cards: steps.flatMap((s) => s.cards), relics: steps.flatMap((s) => s.relics) };
};
async function setProgress(db: Db, c: Client, tank: TankId, o: { xp?: number; unlocked?: number }): Promise<void> {
  await db.query(
    `INSERT INTO tank_progress (user_id, tank, xp, unlocked) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, tank) DO UPDATE SET xp = EXCLUDED.xp, unlocked = EXCLUDED.unlocked`,
    [c.me.id, tank, o.xp ?? 0, o.unlocked ?? 0],
  );
}

async function act(c: Client, action: Parameters<Client['act']>[0]): Promise<RunView> {
  const r = await c.act(action);
  if (typeof r === 'string') throw new Error(`refus inattendu : ${r}`);
  return r.view;
}
const vote = (c: Client): Promise<RunView> => act(c, { t: 'vote', node: 'n' });
/** Joue une carte de sa main : « secret-shot » (deux vident l'ennemi en solo) ou « die » (détruit son tank). */
async function play(c: Client, id: string): Promise<RunView> {
  const card = (await c.view()).combat!.players.find((p) => p.playerId === c.me.id)!.hand.find((x) => x.id === id)!;
  return act(c, { t: 'play', card: card.uid, target: 'e:1' });
}
async function clearRoom(c: Client): Promise<void> {
  await vote(c);
  await play(c, 'secret-shot');
  await play(c, 'secret-shot');
}
async function winSolo(c: Client): Promise<void> {
  for (let floor = 1; floor <= 3; floor++) {
    await clearRoom(c);
    if (floor < 3) await act(c, { t: 'continue' });
  }
}

describe('expérience d’une partie', () => {
  it('est créditée une seule fois, et remontrée à l’identique', async () => {
    const c = await Client.player(server);
    const code = await c.createLobby({ maxPlayers: 1, tank: 'demonteur' });
    await c.attach(code);
    await winSolo(c);
    const { progress } = await c.next('result');
    const level = levelForXp(winXp());
    expect(progress).toEqual({ tank: 'demonteur', xpBefore: 0, xpAfter: winXp(), levelBefore: 1, levelAfter: level, ...gained('demonteur', level) });

    c.send({ m: 'sync' });
    expect((await c.next('result')).progress).toEqual(progress);
    await c.attach(code); // page rechargée
    expect((await c.next('result')).progress).toEqual(progress);
    await server.restart(); // plus rien en mémoire : relu en base
    await c.attach(code);
    expect((await c.next('result')).progress).toEqual(progress);
    expect((await meOf(c)).xp).toEqual({ casemate: 0, billard: 0, rempart: 0, demonteur: winXp() });

    const data = (await c.get<{ xp: Me['xp']; history: { progress: RunProgress; unlocked: number }[] }>('/me/export')).body;
    expect(data.xp).toEqual((await meOf(c)).xp);
    expect(data.history).toMatchObject([{ won: true, unlocked: 1, progress }]);
  });

  it('franchit plusieurs niveaux d’un coup, et la partie suivante en profite', async () => {
    const c = await Client.player(server);
    await setProgress(server.db, c, 'casemate', { unlocked: 10 });
    const code = await c.createLobby({ maxPlayers: 1, difficulty: 10 });
    await c.attach(code);
    expect(seat(await c.view(), c).locked).toEqual(lockedIds({}));
    await winSolo(c);
    const { progress, unlocked } = await c.next('result');
    expect(unlocked).toBeUndefined(); // dernier palier : il n'en ouvre pas d'autre, `best` dit qu'il est gagné
    expect(await meOf(c)).toMatchObject({ unlocked: { casemate: 10 }, best: { casemate: 10, billard: -1 } });
    const after = levelForXp(winXp(10));
    expect(after).toBeGreaterThanOrEqual(3);
    expect(progress).toEqual({ tank: 'casemate', xpBefore: 0, xpAfter: winXp(10), levelBefore: 1, levelAfter: after, ...gained('casemate', after) });

    // Relancée depuis le salon : les déblocages valent aussitôt.
    c.send({ m: 'lobby', op: 'again' });
    await c.next('lobby', (l) => l.lobby.status === 'waiting');
    c.send({ m: 'lobby', op: 'start' });
    const { locked } = seat((await c.next('state')).view, c);
    expect(locked).toEqual(lockedIds({ casemate: winXp(10) }));
    for (const id of [...progress!.cards, ...progress!.relics]) expect(locked).not.toContain(id);

    // Les montées suivantes ne redonnent pas ce qui est déjà acquis.
    await winSolo(c);
    const next = (await c.next('result')).progress!;
    const top = levelForXp(2 * winXp(10));
    expect(next).toEqual({ tank: 'casemate', xpBefore: winXp(10), xpAfter: 2 * winXp(10), levelBefore: after, levelAfter: top, ...gained('casemate', top, after) });
  });

  it('ouvre à tous les tanks les éléments neutres gagnés avec un seul', async () => {
    const c = await Client.player(server);
    const step = TRACKS.casemate.find((s) => s.cards.some((id) => id.startsWith('neutral-')))!;
    const neutral = step.cards.find((id) => id.startsWith('neutral-'))!;
    await setProgress(server.db, c, 'casemate', { xp: LEVEL_XP[step.level - 1]! });
    await c.attach(await c.createLobby({ maxPlayers: 1, tank: 'billard' }));
    const { locked } = seat(await c.view(), c);
    expect(lockedIds({})).toContain(neutral);
    expect(locked).not.toContain(neutral);
    expect(locked).toEqual(expect.arrayContaining(gained('billard', LEVEL_XP.length).cards));
  });

  it('compte une défaite, mais rien pour un abandon sans une seule salle finie', async () => {
    const c = await Client.player(server);
    const total = async (): Promise<number> => (await meOf(c)).xp.casemate;
    const begin = async (): Promise<void> => void (await c.attach(await c.createLobby({ maxPlayers: 1 })));
    const quit = async (): Promise<RunProgress> => {
      c.send({ m: 'lobby', op: 'leave' });
      const r = await c.next('result');
      expect(r.run.abandoned).toBe(true);
      return r.progress!;
    };
    await begin();
    expect(await quit()).toEqual({ tank: 'casemate', xpBefore: 0, xpAfter: 0, levelBefore: 1, levelAfter: 1, cards: [], relics: [] });
    await begin();
    await vote(c); // entré dans la première salle, sans la finir
    expect((await quit()).xpAfter).toBe(0);
    expect(await total()).toBe(0);

    await begin();
    await clearRoom(c);
    expect((await quit()).xpAfter).toBe(roomsXp(1));
    await begin();
    await clearRoom(c);
    await act(c, { t: 'continue' });
    await vote(c);
    expect(await quit()).toMatchObject({ xpBefore: roomsXp(1), xpAfter: roomsXp(1) + roomsXp(2) });

    await begin();
    await vote(c);
    await play(c, 'die');
    expect((await c.next('result')).progress).toMatchObject({ xpBefore: roomsXp(1) + roomsXp(2), xpAfter: 2 * roomsXp(1) + roomsXp(2) });
    expect(await total()).toBe(2 * roomsXp(1) + roomsXp(2));
  });

  it('additionne des fins de partie simultanées, et ne compte pas deux fois la même', async () => {
    const c = await Client.player(server);
    const store = new GameStore(server.db);
    const row = (runId: string, xp: number): ResultRow => ({
      runId, userId: c.me.id, won: false, abandoned: false, difficulty: 0, act: 1, floor: 1, durationSec: 1, tank: 'rempart', players: [], deck: [], relics: [],
      stats: { dmgDealt: 0, dmgTaken: 0, pierces: 0, ricochets: 0, bestHit: 0, kills: 0, elites: 0, bosses: 0, torn: 0, crossfires: 0, cardsPlayed: 0, scrapEarned: 0 },
      killedBy: null, xp,
    });
    const id = c.me.id;
    const same = await Promise.all([1, 2, 3].map(() => store.recordResults([row(`${id}-a`, 70)])));
    expect(same.map((r) => r.get(id)!.progress!.xpAfter)).toEqual([70, 70, 70]);
    const many = await Promise.all([1, 2, 3, 4].map((n) => store.recordResults([row(`${id}-${n}`, 100)])));
    // Chaque partie part du total laissé par une autre : aucun gain perdu, aucun niveau annoncé deux fois.
    const steps = many.map((r) => r.get(id)!.progress!).sort((a, b) => a.xpBefore - b.xpBefore);
    expect(steps.map((p) => [p.xpBefore, p.xpAfter])).toEqual([[70, 170], [170, 270], [270, 370], [370, 470]]);
    expect(steps.flatMap((p) => p.cards)).toEqual(gained('rempart', levelForXp(470), levelForXp(70)).cards);
    expect((await store.progress(id)).xp.rempart).toBe(470);
  });
});

describe('à plusieurs', () => {
  it('chacun joue avec ses propres déblocages, et ne voit pas ceux des autres', async () => {
    const [host, guest] = [await Client.player(server), await Client.player(server)];
    const start = LEVEL_XP[4]! - 1; // à un point du niveau 5
    await setProgress(server.db, guest, 'billard', { xp: start });
    const code = await host.createLobby();
    await host.attach(code);
    await guest.post(`/lobbies/${code}/join`, { tank: 'billard' });
    await guest.attach(code);
    guest.send({ m: 'lobby', op: 'ready', on: true });
    await host.next('lobby', (l) => l.lobby.players[1]?.ready === true);
    host.send({ m: 'lobby', op: 'start' });
    const first = await Promise.all([host, guest].map(async (c) => (await c.next('state')).view));
    const full = await Promise.all([host, guest].map((c) => c.view()));
    for (const [h, g] of [first, full] as [RunView, RunView][]) {
      expect(seat(h, host).locked).toEqual(lockedIds({}));
      expect(seat(g, guest).locked).toEqual(lockedIds({ billard: start }));
      expect(seat(h, guest)).not.toHaveProperty('locked');
      expect(seat(g, host)).not.toHaveProperty('locked');
    }

    await vote(host);
    await vote(guest);
    await play(guest, 'die');
    await guest.disconnect(); // absent au moment de la fin
    await play(host, 'die');
    expect((await host.next('result')).progress).toMatchObject({ tank: 'casemate', xpBefore: 0, xpAfter: roomsXp(1), levelAfter: 1 });
    await guest.attach(code);
    expect((await guest.next('result')).progress).toEqual({
      tank: 'billard', xpBefore: start, xpAfter: start + roomsXp(1), levelBefore: 4, levelAfter: 5, ...gained('billard', 5, 4),
    });
    expect([(await meOf(host)).xp, (await meOf(guest)).xp]).toMatchObject([{ casemate: roomsXp(1), billard: 0 }, { casemate: 0, billard: start + roomsXp(1) }]);
  });

  it('paie une fois celui qui part et ceux qui finissent', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    await vote(a);
    await vote(b);
    for (const c of [a, a, b, b]) await play(c, 'secret-shot'); // 20 PV par joueur
    a.send({ m: 'lobby', op: 'leave' });
    expect((await a.next('result')).progress).toMatchObject({ tank: 'casemate', xpAfter: roomsXp(1) });
    await b.next('lobby', (l) => l.lobby.players.length === 1);
    await act(b, { t: 'continue' });
    await clearRoom(b);
    await act(b, { t: 'continue' });
    await clearRoom(b);
    expect((await b.next('result')).progress).toMatchObject({ tank: 'billard', xpAfter: winXp() });
    expect([(await meOf(a)).xp.casemate, (await meOf(b)).xp.billard]).toEqual([roomsXp(1), winXp()]);
  });
});

it('redémarré au moment de la fin, crédite chacun une fois et montre le même résultat', async () => {
  const own = await startServer();
  try {
    const { code, players: [a, b] } = await startCoop(own, 2);
    await vote(a);
    await vote(b);
    await play(a, 'die');
    await play(b, 'die');
    const first = (await a.next('result')).progress;
    expect(first).toMatchObject({ xpBefore: 0, xpAfter: roomsXp(1) });
    await pause(50);
    // L'arrêt tombe entre le dernier coup et l'historique, puis entre l'historique et l'enregistrement du salon.
    for (const wipe of [true, false]) {
      await own.app.close();
      if (wipe) for (const table of ['run_history', 'tank_progress']) await own.db.query(`DELETE FROM ${table}`);
      await own.db.query(`UPDATE lobbies SET status = 'playing'`);
      await own.restart();
      for (const c of [a, b]) await c.attach(code);
      expect((await a.next('result')).progress).toEqual(first);
      expect((await b.next('result')).progress).toMatchObject({ tank: 'billard', xpBefore: 0, xpAfter: roomsXp(1) });
      expect([(await meOf(a)).xp.casemate, (await meOf(b)).xp.billard]).toEqual([roomsXp(1), roomsXp(1)]);
    }
  } finally {
    await own.stop();
  }
});

it('met à niveau une base d’avant l’expérience sans rien perdre, partie en cours comprise', async () => {
  const db = await openTestDb();
  try {
    await migrate(db, MIGRATIONS.filter((m) => m.id <= 3));
    const id = 'ancien';
    await db.query(
      `INSERT INTO users (id, email, email_verified_at, name, name_key, password_hash, lang, terms_accepted_at) VALUES ($1, 'ancien@example.test', now(), 'Ancien', 'ancien', $2, 'fr', now())`,
      [id, await hashPassword(PASSWORD, 10)],
    );
    await db.query(`INSERT INTO tank_progress (user_id, tank, runs, wins, best, unlocked) VALUES ($1, 'casemate', 7, 3, 2, 3)`, [id]);
    const players = JSON.stringify([{ id, name: 'Ancien', tank: 'casemate' }]);
    await db.query(
      `INSERT INTO run_history (run_id, user_id, won, abandoned, difficulty, act, floor, duration_sec, tank, players, deck, relics, stats, unlocked)
       VALUES ('vieille', $1, true, false, 2, 3, 16, 3600, 'casemate', $2::jsonb, '[]', '[]', '{}', 3)`, [id, players],
    );
    // Partie en cours enregistrée par l'ancienne version : son état n'a pas de liste `locked`.
    const old: RunState = fakeEngine.createRun({ seed: 'g', difficulty: 0, players: [{ id, name: 'Ancien', tank: 'casemate' }] }).state;
    expect(old.players[0]).not.toHaveProperty('locked');
    await db.query(
      `INSERT INTO lobbies (code, visibility, difficulty, max_players, status, host_id, members, run_id, run_state, rev)
       VALUES ('BCDFGH', 'private', 0, 1, 'playing', $1, $2::jsonb, 'reprise', $3::json, 1)`,
      [id, JSON.stringify([{ id, name: 'Ancien', tank: 'casemate', ready: true }]), JSON.stringify(old)],
    );

    const own = await startServer({}, undefined, db);
    try {
      expect(await db.query('SELECT id FROM schema_migrations ORDER BY id')).toEqual(MIGRATIONS.map((m) => ({ id: m.id })));
      const c = new Client(own);
      c.me = (await c.post<{ me: Me }>('/auth/login', { email: 'ancien@example.test', password: PASSWORD })).body.me;
      expect(c.me).toMatchObject({ unlocked: { casemate: 3, billard: 0 }, xp: { casemate: 0, billard: 0 }, lobby: 'BCDFGH' });
      expect((await c.get<{ runs: HistoryRun[] }>('/me/history')).body.runs).toMatchObject([{ won: true, difficulty: 2, floor: 16 }]);

      await c.attach('BCDFGH');
      expect(seat(await c.view(), c)).not.toHaveProperty('locked'); // elle finit comme elle a commencé, tout ouvert
      await winSolo(c);
      expect(await c.next('result')).toMatchObject({ run: { won: true }, progress: { xpBefore: 0, xpAfter: winXp() } });
      expect((await c.get<Collection>('/me/collection')).body.tanks.casemate).toEqual({ runs: 8, wins: 4, best: 2 });
      expect(await meOf(c)).toMatchObject({ unlocked: { casemate: 3 }, best: { casemate: 2 }, xp: { casemate: winXp() } });
      const { history } = (await c.get<{ history: object[] }>('/me/export')).body;
      expect(history.map((h) => 'progress' in h)).toEqual([true, false]);
    } finally {
      await own.stop();
    }
  } finally {
    await db.close();
  }
});
