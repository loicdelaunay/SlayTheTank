import type { CardInst, GameEvent, RunView } from '@angle-mort/engine';
import { connect } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Config } from '../src/config.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrations.ts';
import type { Collection, HistoryRun, Me } from '../src/protocol.ts';
import { AWAY_MS, Client, openTestDb, PASSWORD, pause, startCoop, startServer, type TestServer } from './harness.ts';

let server: TestServer;
beforeAll(async () => void (server = await startServer()));
afterAll(() => server.stop());

const handOf = (v: RunView, id: string): CardInst[] => v.combat!.players.find((p) => p.playerId === id)!.hand;
const ok = <T>(r: T | string): T => {
  if (typeof r === 'string') throw new Error(`refus inattendu : ${r}`);
  return r;
};
/** Vide l'ennemi : une carte « secret-shot » par action. */
async function shoot(c: Client): Promise<RunView> {
  const card = handOf(await c.view(), c.me.id).find((x) => x.id === 'secret-shot')!;
  return ok(await c.act({ t: 'play', card: card.uid, target: 'e:1' })).view;
}
async function winSolo(c: Client): Promise<void> {
  for (let floor = 1; floor <= 3; floor++) {
    ok(await c.act({ t: 'vote', node: `n${floor}` }));
    await shoot(c);
    await shoot(c);
    if (floor < 3) ok(await c.act({ t: 'continue' }));
  }
}

describe('partie en solo', () => {
  it('démarre avec le salon, se gagne, s’enregistre et se relance', async () => {
    const c = await Client.player(server);
    const code = await c.createLobby({ maxPlayers: 1, tank: 'demonteur' });
    await c.connect();
    c.send({ m: 'attach', code });
    expect((await c.next('lobby')).lobby).toMatchObject({ status: 'playing', maxPlayers: 1 });
    expect(await c.next('state')).toMatchObject({ rev: 1, full: true });
    c.send({ m: 'lobby', op: 'start' }); // un client qui insiste ne casse rien
    await c.next('state');

    await winSolo(c);
    const { run, unlocked } = await c.next('result');
    expect(unlocked).toBe(1);
    expect(run).toMatchObject({
      won: true, abandoned: false, difficulty: 0, act: 1, floor: 3, tank: 'demonteur', players: [{ name: c.me.name, tank: 'demonteur' }], relics: ['starter-relic'],
      deck: [{ id: 'starter-shot', up: false }, { id: 'starter-plate', up: false }], stats: { cardsPlayed: 6 },
    });
    expect(run.killedBy).toBeUndefined();
    expect(await c.act({ t: 'vote', node: 'n1' })).toBe('bad-phase');

    const me = (await c.get<{ me: Me }>('/me')).body.me;
    expect(me.unlocked.demonteur).toBe(1);
    expect(me.lobby).toBeNull();
    expect((await c.get<{ runs: HistoryRun[] }>('/me/history')).body.runs).toEqual([run]);

    // Recharger la page montre de nouveau le résultat.
    await c.attach(code);
    expect(await c.next('result')).toMatchObject({ run: { id: run.id }, unlocked: 1 });

    c.send({ m: 'lobby', op: 'again' });
    await c.next('lobby', (l) => l.lobby.status === 'waiting');
    c.send({ m: 'lobby', op: 'config', difficulty: 1 });
    c.send({ m: 'lobby', op: 'start' });
    expect((await c.next('state')).view).toMatchObject({ difficulty: 1, phase: 'map' });
  });

  it('remplit la collection avec ce qui a été vu', async () => {
    const c = await Client.player(server);
    await c.attach(await c.createLobby({ maxPlayers: 1 }));
    ok(await c.act({ t: 'vote', node: 'n1' }));
    await shoot(c);
    await shoot(c);
    await pause(60);
    const { body } = await c.get<Collection>('/me/collection');
    expect(new Set(body.cards)).toEqual(new Set(['starter-shot', 'starter-plate', 'secret-shot', 'die', 'reward-a', 'reward-b']));
    expect(body.relics).toEqual(expect.arrayContaining(['starter-relic', 'relic-seen']));
    expect(body.enemies).toEqual(['moustique']);
    expect(body.potions).toEqual(['glue']);
    expect(body.tanks.casemate).toEqual({ runs: 0, wins: 0, best: -1 });
  });

  it('enregistre une défaite avec la rencontre fatale, puis un abandon', async () => {
    const c = await Client.player(server);
    await c.attach(await c.createLobby({ maxPlayers: 1 }));
    ok(await c.act({ t: 'vote', node: 'n1' }));
    const die = handOf(await c.view(), c.me.id).find((x) => x.id === 'die')!;
    ok(await c.act({ t: 'play', card: die.uid }));
    expect((await c.next('result')).run).toMatchObject({ won: false, abandoned: false, killedBy: 'encounter-1' });

    await c.disconnect();
    await c.attach(await c.createLobby({ maxPlayers: 1 })); // quitte tout seul le salon terminé
    expect((await c.post('/lobbies', { visibility: 'private', difficulty: 0, maxPlayers: 1, tank: 'casemate' })).body).toEqual({ error: 'run-active' });
    c.send({ m: 'lobby', op: 'leave' });
    expect((await c.next('result')).run).toMatchObject({ won: false, abandoned: true });
    expect((await c.get<{ me: Me }>('/me')).body.me.lobby).toBeNull();
    const { runs } = (await c.get<{ runs: HistoryRun[] }>('/me/history')).body;
    expect(runs.map((r) => r.abandoned)).toEqual([true, false]);
    expect((await c.get<{ runs: HistoryRun[] }>(`/me/history?before=${runs[0]!.id}`)).body.runs.map((r) => r.id)).toEqual([runs[1]!.id]);
    expect((await c.get<Collection>('/me/collection')).body.tanks.casemate).toEqual({ runs: 2, wins: 0, best: -1 });
  });

  it('refuse une action sans changer l’état', async () => {
    const c = await Client.player(server);
    await c.attach(await c.createLobby({ maxPlayers: 1 }));
    ok(await c.act({ t: 'vote', node: 'n1' }));
    const before = await c.view();
    expect(await c.act({ t: 'play', card: 'inconnue', target: 'e:1' })).toBe('not-in-hand');
    expect(await c.act({ t: 'play', card: handOf(before, c.me.id)[0]!.uid, target: 'boom' })).toBe('server-error'); // panne du moteur
    expect(await c.view()).toEqual(before);
    c.send({ m: 'act', seq: 1, action: { t: 'ready', on: true } }); // numéro déjà servi
    expect((await c.next('reject')).code).toBe('bad-request');
    expect(await c.view()).toEqual(before);
  });
});

describe('partie à plusieurs', () => {
  it('diffuse à chacun sa vue, sans rien révéler', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    const seen: string[] = [];
    b.ws!.on('message', (d) => void seen.push(d.toString()));
    ok(await a.act({ t: 'vote', node: 'n1' }));
    const second = ok(await b.act({ t: 'vote', node: 'n1' }));
    const mine = await a.next('state', (s) => s.view.phase === 'combat');
    expect(mine.by).toBe(b.me.id);
    expect(mine.view.you).toBe(a.me.id);

    // Chacun voit sa main ; celle de l'allié est retournée, y compris dans les événements.
    expect(handOf(second.view, b.me.id).map((c) => c.id)).toEqual(['secret-shot', 'secret-shot', 'die']);
    expect(handOf(second.view, a.me.id).map((c) => c.id)).toEqual(['hidden', 'hidden', 'hidden']);
    const added = (events: unknown[]) => (events as GameEvent[]).filter((e) => e.e === 'cardAdded').map((e) => [e.player, e.card.id]);
    expect(added(second.events)).toEqual([[a.me.id, 'hidden'], [b.me.id, 'secret-shot']]);
    expect(added(mine.events)).toEqual([[a.me.id, 'secret-shot'], [b.me.id, 'hidden']]);

    await b.view();
    const wire = seen.join('');
    for (const c of handOf(mine.view, a.me.id)) expect(wire).not.toContain(`"${c.uid}"`); // l'uid suffirait à retrouver la carte dans le paquet
    expect(wire).not.toMatch(/"seed"|"rng"|"relicPool"|future-relic/);
    const [{ run_state }] = await until(async () => server.db.query<{ run_state: { seed: string } }>('SELECT run_state FROM lobbies WHERE run_state IS NOT NULL AND members @> $1::jsonb', [JSON.stringify([{ id: a.me.id }])])) as [{ run_state: { seed: string } }];
    expect(run_state.seed).toMatch(/^[0-9a-f]{32}$/);
    expect(wire).not.toContain(run_state.seed);
    expect(wire).not.toContain('example.test'); // pas l'e-mail des autres
  });

  it('numérote les états sans trou et les donne à tous', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    const revs: number[] = [];
    b.ws!.on('message', (d) => {
      const m = JSON.parse(d.toString()) as { m: string; rev: number };
      if (m.m === 'state') revs.push(m.rev);
    });
    await Promise.all([a.act({ t: 'vote', node: 'n1' }), b.act({ t: 'vote', node: 'n1' })]);
    await Promise.all([shoot(a), a.act({ t: 'ready', on: false })]);
    await b.act({ t: 'ready', on: true });
    const live = revs.filter((r, i) => r !== revs[i - 1]);
    expect(live).toEqual(live.map((_, i) => live[0]! + i));
    expect(live.at(-1)).toBeGreaterThanOrEqual(6);
  });

  it('relaie signaux et cartes envisagées, en vérifiant leurs cibles', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    await a.act({ t: 'vote', node: 'n1' });
    await b.act({ t: 'vote', node: 'n1' });
    a.send({ m: 'signal', id: 'focus', target: 'e:1' });
    expect(await b.next('signal')).toEqual({ m: 'signal', from: a.me.id, id: 'focus', target: 'e:1' });
    a.send({ m: 'signal', id: 'gg', target: '<script>' });
    expect(await b.next('signal')).toEqual({ m: 'signal', from: a.me.id, id: 'gg' });
    expect((await a.next('signal')).id).toBe('focus'); // l'émetteur voit aussi sa bulle
    const card = handOf(await a.view(), a.me.id)[0]!.uid;
    a.send({ m: 'hover', card, target: 'e:1' });
    expect(await b.next('hover')).toEqual({ m: 'hover', from: a.me.id, card, target: 'e:1' });
    a.send({ m: 'hover', card: 'fausse', target: 'e:1' });
    a.send({ m: 'hover', card: null, target: null });
    expect(await b.next('hover', (h) => h.target === null)).toMatchObject({ card: null });
  });

  it('relaie le curseur, sa dernière position, puis son départ', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    const at = { on: 'n:n1', x: 500, y: -20 };
    a.send({ m: 'cursor', at });
    expect(await b.next('cursor')).toEqual({ m: 'cursor', from: a.me.id, at });
    for (let x = 0; x < 60; x++) a.send({ m: 'cursor', at: { on: 'stage', x, y: 1 } });
    expect((await b.next('cursor', (c) => c.at?.x === 59)).at).toEqual({ on: 'stage', x: 59, y: 1 });
    // Une rafale de curseurs est perdue en partie, mais ne coûte ni la connexion ni une action.
    for (let x = 0; x < 400; x++) a.send({ m: 'cursor', at: { on: 'stage', x, y: 2 } });
    await a.act({ t: 'vote', node: 'n1' });
    await a.disconnect();
    expect((await b.next('cursor', (c) => c.at === null)).from).toBe(a.me.id);
  });

  it('refuse un repère de curseur inventé', async () => {
    const { players: [a] } = await startCoop(server, 2);
    a.send({ m: 'cursor', at: { on: '<img src=x>', x: 0, y: 0 } });
    expect((await a.next('error')).code).toBe('bad-request');
  });

  it('reprend après une coupure, avec un état complet', async () => {
    const { code, players: [a, b] } = await startCoop(server, 2);
    await a.act({ t: 'vote', node: 'n1' });
    await b.disconnect();
    const away = await a.next('lobby', (l) => !l.lobby.players[1]!.connected);
    expect(away.lobby.players[1]!.awayMs).toBeGreaterThan(0);
    await b.attach(code);
    const state = await b.next('state');
    expect(state).toMatchObject({ full: true, events: [] });
    expect(state.view.players[0]!.vote).toBe('n1');
    ok(await b.act({ t: 'vote', node: 'n1' }));
    expect((await a.next('state', (s) => s.view.phase === 'combat')).view.combat!.turn).toBe(1);
  });

  it('à deux, le joueur présent suffit pour finir le tour de l’absent', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    await a.act({ t: 'vote', node: 'n1' });
    await b.act({ t: 'vote', node: 'n1' });
    await b.disconnect();
    expect((await a.next('awayVote', (v) => v.votes.length > 0)).votes).toEqual([{ target: b.me.id, yes: [], needed: 1 }]);
    await a.act({ t: 'ready', on: true });
    a.send({ m: 'voteAway', target: b.me.id });
    expect((await a.next('state', (s) => s.view.combat!.turn === 2)).view.combat!.players[1]!.ready).toBe(false);
  });

  it('refuse un vote contre un joueur présent, ou absent depuis peu', async () => {
    const patient = await startServer({ awayVoteAfterMs: 60_000 }, undefined, server.db);
    try {
      const { players: [a, b] } = await startCoop(patient, 2);
      a.send({ m: 'voteAway', target: b.me.id });
      expect((await a.next('error')).code).toBe('bad-request');
      await b.disconnect();
      await a.next('lobby', (l) => !l.lobby.players[1]!.connected);
      a.send({ m: 'voteAway', target: b.me.id });
      expect((await a.next('error')).code).toBe('bad-request');
    } finally {
      await patient.stop();
    }
  });

  it('tient pour absent un joueur connecté qui ne joue plus, jusqu’à son prochain geste', async () => {
    const idleAfterMs = 400;
    const own = await startServer({ idleAfterMs }, undefined, server.db);
    try {
      const { players: [a, b] } = await startCoop(own, 2);
      for (const p of [a, b]) await p.act({ t: 'vote', node: 'n1' });
      // Attendre les autres n'est pas être inactif : le délai part du moment où la partie attend quelque chose de lui.
      await b.act({ t: 'ready', on: true });
      await pause(idleAfterMs + 50);
      await a.act({ t: 'ready', on: true });
      await b.next('state', (s) => s.view.combat!.turn === 2);
      await own.app.rooms.upkeep();
      a.send({ m: 'voteAway', target: b.me.id });
      expect((await a.next('error')).code).toBe('bad-request');

      await a.act({ t: 'ready', on: true });
      await pause(idleAfterMs + 50);
      b.send({ m: 'ping' }); // un onglet oublié bat tout seul
      await b.next('pong');
      await own.app.rooms.upkeep();
      const gone = (await a.next('lobby', (l) => !l.lobby.players[1]!.connected)).lobby.players[1]!;
      expect(gone.awayMs).toBeGreaterThanOrEqual(idleAfterMs);
      expect((await a.next('awayVote', (v) => v.votes.length > 0)).votes).toEqual([{ target: b.me.id, yes: [], needed: 1 }]);
      a.send({ m: 'voteAway', target: b.me.id });
      await a.next('state', (s) => s.view.combat!.turn === 3);
      // Toujours pas de geste : inutile d'attendre à chaque tour.
      await a.next('awayVote', (v) => v.votes[0]?.target === b.me.id && !v.votes[0].yes.length);

      b.send({ m: 'signal', id: 'wait' });
      await a.next('lobby', (l) => l.lobby.players[1]!.connected && l.lobby.players[1]!.awayMs === 0);
      await a.next('awayVote', (v) => v.votes.length === 0);
      a.send({ m: 'voteAway', target: b.me.id });
      expect((await a.next('error')).code).toBe('bad-request');
    } finally {
      await own.stop();
    }
  });

  it('à quatre, il faut la majorité des présents, et le retour annule le vote', async () => {
    const { code, players: [a, b, c, d] } = await startCoop(server, 4);
    for (const p of [a, b, c, d]) await p.act({ t: 'vote', node: 'n1' });
    for (const p of [a, b, c]) await p.act({ t: 'ready', on: true });
    await d.disconnect();
    expect((await a.next('awayVote', (v) => v.votes.length > 0)).votes).toEqual([{ target: d.me.id, yes: [], needed: 2 }]);
    a.send({ m: 'voteAway', target: d.me.id });
    expect((await b.next('awayVote', (v) => v.votes[0]?.yes.length === 1)).votes[0]!.yes).toEqual([a.me.id]);
    a.send({ m: 'voteAway', target: d.me.id }); // voter deux fois ne compte qu'une fois
    await d.attach(code);
    await a.next('awayVote', (v) => v.votes.length === 0);
    expect((await a.view()).combat!.turn).toBe(1);

    await d.disconnect();
    await a.next('awayVote', (v) => v.votes.length > 0);
    a.send({ m: 'voteAway', target: d.me.id });
    await b.next('awayVote', (v) => v.votes[0]?.yes.length === 1);
    b.send({ m: 'voteAway', target: d.me.id });
    await c.next('state', (s) => s.view.combat!.turn === 2);
  });

  it('continue quand un joueur abandonne, et chacun a son résultat', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    a.send({ m: 'lobby', op: 'leave' }); // l'hôte s'en va
    expect((await a.next('result')).run).toMatchObject({ abandoned: true, won: false });
    const { lobby } = await b.next('lobby', (l) => l.lobby.players.length === 1);
    expect(lobby.players[0]).toMatchObject({ id: b.me.id, host: true });
    await winSolo(b);
    expect((await b.next('result')).run).toMatchObject({ won: true, tank: 'billard' });
    expect((await a.get<{ runs: HistoryRun[] }>('/me/history')).body.runs).toHaveLength(1);
    await a.disconnect();
  });

  it('retourne au salon avec les mêmes joueurs après la fin', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    await a.act({ t: 'vote', node: 'n1' });
    await b.act({ t: 'vote', node: 'n1' });
    for (const p of [a, b]) await p.act({ t: 'play', card: handOf(await p.view(), p.me.id).find((x) => x.id === 'die')!.uid });
    await a.next('result');
    await b.next('result');
    b.send({ m: 'lobby', op: 'again' });
    a.send({ m: 'lobby', op: 'again' }); // les deux cliquent : sans conséquence
    const { lobby } = await a.next('lobby', (l) => l.lobby.status === 'waiting');
    expect(lobby.players.map((p) => [p.id, p.ready])).toEqual([[a.me.id, false], [b.me.id, false]]);
    b.send({ m: 'lobby', op: 'ready', on: true });
    await a.next('lobby', (l) => l.lobby.players[1]!.ready);
    a.send({ m: 'lobby', op: 'start' });
    expect((await b.next('state')).rev).toBe(1);
  });

  it('n’attend pas, au retour au salon, un joueur parti sans prévenir', async () => {
    const { code, players: [a, b] } = await startCoop(server, 2);
    await a.act({ t: 'vote', node: 'n1' });
    await b.act({ t: 'vote', node: 'n1' });
    for (const p of [a, b]) await p.act({ t: 'play', card: handOf(await p.view(), p.me.id).find((x) => x.id === 'die')!.uid });
    await a.next('result');
    await b.disconnect();
    await pause(AWAY_MS + 100);
    a.send({ m: 'lobby', op: 'again' });
    const { lobby } = await a.next('lobby', (l) => l.lobby.status === 'waiting');
    expect(lobby.players.map((p) => p.id)).toEqual([a.me.id]);
    expect((await b.get<{ me: Me }>('/me')).body.me.lobby).toBeNull();
    expect((await b.post(`/lobbies/${code}/join`)).body).toEqual({ code });
  });

  it('supprime un compte en pleine partie : les autres continuent, son pseudo disparaît', async () => {
    const { players: [a, b] } = await startCoop(server, 2);
    // Une partie finie ensemble laisse les deux pseudos dans l'historique de b.
    await a.act({ t: 'vote', node: 'n1' });
    await b.act({ t: 'vote', node: 'n1' });
    for (const p of [a, b]) await p.act({ t: 'play', card: handOf(await p.view(), p.me.id).find((x) => x.id === 'die')!.uid });
    await b.next('result');
    a.send({ m: 'lobby', op: 'again' });
    await b.next('lobby', (l) => l.lobby.status === 'waiting');
    b.send({ m: 'lobby', op: 'ready', on: true });
    await a.next('lobby', (l) => l.lobby.players[1]?.ready === true);
    a.send({ m: 'lobby', op: 'start' });
    await b.next('state');

    expect((await a.request('DELETE', '/me', { password: PASSWORD })).status).toBe(200);
    await a.until(() => a.closed?.code === 4401, 'fermeture');
    expect((await b.next('state')).view.players.map((p) => p.id)).toEqual([b.me.id]);
    const { runs } = (await b.get<{ runs: HistoryRun[] }>('/me/history')).body;
    expect(runs[0]!.players).toEqual([{ name: '—', tank: 'casemate' }, { name: b.me.name, tank: 'billard' }]);
    await pause(50);
    const dump = JSON.stringify([await server.db.query('SELECT * FROM run_history'), await server.db.query('SELECT * FROM lobbies'), await server.db.query('SELECT * FROM users')]);
    expect(dump).not.toContain(a.me.id);
    expect(dump).not.toContain(`"${a.me.name}"`);
  });
});

describe('redémarrage du serveur', () => {
  let db: Db;
  beforeAll(async () => void (db = await openTestDb()));
  afterAll(() => db.close());
  const boot = async (over: Partial<Config> = {}): Promise<TestServer> => {
    await migrate(db);
    await db.query('DELETE FROM lobbies');
    await db.query('DELETE FROM users');
    return startServer(over, undefined, db);
  };
  it('retrouve la partie, les absents et la suite', async () => {
    const own = await boot();
    try {
      const { code, players: [a, b] } = await startCoop(own, 2);
      await a.act({ t: 'vote', node: 'n1' });
      await b.act({ t: 'vote', node: 'n1' });
      await shoot(a);
      const before = await a.view();
      await own.restart();
      await a.until(() => a.closed?.code === 1012, 'fermeture');
      expect((await a.get<{ me: Me }>('/me')).body.me.lobby).toBe(code);
      await a.attach(code);
      const state = await a.next('state');
      expect(state).toMatchObject({ full: true });
      expect(state.view).toEqual(before);
      // L'autre n'est pas revenu : passé le délai après le redémarrage, le vote s'ouvre.
      await a.next('awayVote', (v) => v.votes.length > 0);
      await a.act({ t: 'ready', on: true });
      a.send({ m: 'voteAway', target: b.me.id });
      await a.next('state', (s) => s.view.combat!.turn === 2);
      await b.attach(code);
      expect(handOf((await b.next('state')).view, b.me.id)).toHaveLength(3);
      await shoot(b);
    } finally {
      await own.stop();
    }
  });

  it('conclut une partie terminée juste avant l’arrêt, une seule fois', async () => {
    const own = await boot();
    try {
      const c = await Client.player(own);
      const code = await c.createLobby({ maxPlayers: 1 });
      await c.attach(code);
      await winSolo(c);
      await c.next('result');
      await pause(50);
      // Comme si l'arrêt était tombé entre le dernier coup et l'historique, puis après l'historique.
      for (const wipe of [true, false]) {
        await own.app.close();
        if (wipe) {
          await own.db.query('DELETE FROM run_history');
          await own.db.query('DELETE FROM tank_progress');
        }
        await own.db.query(`UPDATE lobbies SET status = 'playing'`);
        await own.restart();
        await c.attach(code);
        expect((await c.next('result')).unlocked).toBe(1);
        const { tanks } = (await c.get<Collection>('/me/collection')).body;
        expect(tanks.casemate).toEqual({ runs: 1, wins: 1, best: 0 });
        expect((await c.get<{ runs: HistoryRun[] }>('/me/history')).body.runs).toHaveLength(1);
      }
    } finally {
      await own.stop();
    }
  });

  it('coupé net juste après l’historique, retrouve une partie finie et non une partie en cours', async () => {
    await migrate(db);
    await db.query('DELETE FROM lobbies');
    // La base « meurt » pour ce serveur dès que l'historique est validé : rien de ce qu'il écrirait ensuite n'arrive.
    let dead = false;
    const alive = <T>(run: () => Promise<T>): Promise<T> => (dead ? Promise.reject(new Error('serveur coupé')) : run());
    const mortal: Db = {
      ...db, query: (q, p) => alive(() => db.query(q, p)),
      tx: (fn) => alive(async () => {
        let history = false;
        const out = await db.tx((t) => fn({ query: (q, p) => ((history ||= q.includes('INTO run_history')), t.query(q, p)) }));
        dead ||= history;
        return out;
      }),
    };
    const first = await startServer({ saveDelayMs: 60_000 }, undefined, mortal);
    const c = await Client.player(first);
    const code = await c.createLobby({ maxPlayers: 1 });
    await c.attach(code);
    ok(await c.act({ t: 'vote', node: 'n1' }));
    await first.app.rooms.flush(); // dernier enregistrement avant la fin : partie en cours
    const die = handOf(await c.view(), c.me.id).find((x) => x.id === 'die')!;
    ok(await c.act({ t: 'play', card: die.uid }));
    const { run } = await c.next('result');
    expect(dead).toBe(true);
    await first.stop();

    const second = await startServer({}, undefined, db);
    try {
      const back = new Client(second);
      back.cookie = c.cookie;
      await back.attach(code);
      expect((await back.next('state')).view.phase).toBe('defeat');
      expect((await back.next('result')).run).toEqual(run);
      expect((await back.get<{ runs: HistoryRun[] }>('/me/history')).body.runs).toHaveLength(1);
    } finally {
      await second.stop();
    }
  });

  it('s’arrête vite et sans rien perdre malgré des connexions muettes', async () => {
    const own = await boot({ saveDelayMs: 60_000 });
    try {
      const c = await Client.player(own);
      await c.attach(await c.createLobby({ maxPlayers: 1 }));
      ok(await c.act({ t: 'vote', node: 'n1' }));
      const { hostname, port } = new URL(own.url);
      const post = 'POST /api/auth/login HTTP/1.1\r\nHost: x\r\n';
      const upgrade = 'GET /ws HTTP/1.1\r\nHost: x\r\nOrigin: http://localhost:5173\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n'
        + 'Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n';
      // Rien, des en-têtes coupés, un corps coupé, et un WebSocket refusé dont le client ne répond pas à la fermeture.
      const cut = ['', post, `${post}x-am: 1\r\ncontent-type: application/json\r\ncontent-length: 100\r\n\r\n{`, upgrade].map((text) => {
        const s = connect(Number(port), hostname, () => s.write(text));
        s.on('error', () => undefined).resume();
        return new Promise((ok) => s.once('close', ok));
      });
      await pause(200);
      const started = Date.now();
      let closed = false;
      const closing = own.app.close().then(() => (closed = true));
      await until(() => own.db.query(`SELECT 1 FROM lobbies WHERE run_state ->> 'phase' = 'combat'`));
      expect(closed, 'partie enregistrée avant d’attendre les connexions').toBe(false);
      await closing;
      expect(Date.now() - started).toBeLessThan(5_000);
      await Promise.all(cut);
      await c.until(() => c.closed?.code === 1012, 'fermeture');
    } finally {
      await own.stop();
    }
  });

  it('traverse une panne de base sans rien perdre', async () => {
    let down = false;
    const guard = <T>(run: () => Promise<T>): Promise<T> => (down ? Promise.reject(new Error('base en panne')) : run());
    const flaky: Db = { ...db, query: (q, p) => guard(() => db.query(q, p)), tx: (fn) => guard(() => db.tx(fn)) };
    await migrate(db);
    await db.query('DELETE FROM lobbies');
    const own = await startServer({}, undefined, flaky);
    try {
      const [c, quitter] = [await Client.player(own), await Client.player(own)];
      const code = await c.createLobby({ maxPlayers: 1 });
      await c.attach(code);
      await quitter.attach(await quitter.createLobby({ maxPlayers: 1 }));
      down = true;
      await winSolo(c); // la partie continue en mémoire
      quitter.send({ m: 'lobby', op: 'leave' });
      await pause(1_500);
      expect(c.inbox.some((m) => m.m === 'result')).toBe(false);
      down = false;
      await own.app.rooms.upkeep();
      expect((await c.next('result')).run.won).toBe(true);
      expect((await c.get<Collection>('/me/collection')).body.tanks.casemate).toEqual({ runs: 1, wins: 1, best: 0 });
      await until(() => db.query(`SELECT 1 FROM lobbies WHERE code = $1 AND status = 'ended'`, [code]));
      await until(() => db.query('SELECT 1 FROM run_history WHERE user_id = $1 AND abandoned', [quitter.me.id]));
      expect(own.logs.join('')).toContain('base en panne');
    } finally {
      down = false;
      await own.stop();
    }
  });

  it('garde une partie sans joueur 7 jours, puis la classe en abandon', async () => {
    const own = await boot({ unloadAfterMs: 0 });
    try {
      const c = await Client.player(own);
      const code = await c.createLobby({ maxPlayers: 1 });
      await c.attach(code);
      await c.act({ t: 'vote', node: 'n1' });
      await c.disconnect();
      await pause(50);
      await own.app.rooms.upkeep(Date.now() + 6 * 86_400_000); // sort de la mémoire, reste en base
      await c.attach(code);
      expect((await c.next('state')).view.phase).toBe('combat');
      await c.disconnect();
      await pause(50);
      await own.app.rooms.upkeep(Date.now() + 8 * 86_400_000);
      expect((await c.get<{ me: Me }>('/me')).body.me.lobby).toBeNull();
      expect((await c.get<{ runs: HistoryRun[] }>('/me/history')).body.runs).toMatchObject([{ abandoned: true, floor: 1 }]);
      await pause(50);
      expect(await own.db.query('SELECT 1 FROM lobbies')).toHaveLength(0);
    } finally {
      await own.stop();
    }
  });
});

/** Attend qu'une requête trouve quelque chose (l'enregistrement est légèrement différé). */
async function until<T>(probe: () => Promise<T[]>): Promise<T[]> {
  for (let i = 0; i < 500; i++) {
    const rows = await probe();
    if (rows.length) return rows;
    await pause(20);
  }
  throw new Error('rien en base');
}
