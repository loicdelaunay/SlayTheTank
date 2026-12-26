import { deflateRawSync } from 'node:zlib';
import * as engine from '@angle-mort/engine';
import type { Action, RunState, RunView } from '@angle-mort/engine';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Collection, HistoryRun, Me, ServerMsg } from '../src/protocol.ts';
import { Client, pause, startCoop, startServer, type TestServer } from './harness.ts';

/** Le vrai moteur derrière le vrai serveur : des robots jouent par WebSocket jusqu'à la fin de la partie. */
let server: TestServer;
beforeAll(async () => void (server = await startServer({}, engine)));
afterAll(() => server.stop());

const over = (v: RunView): boolean => v.phase === 'victory' || v.phase === 'defeat';

/** Joue au hasard parmi ce que la VUE permet : preuve qu'un client en sait assez pour jouer. */
async function bot(c: Client, limitMs: number, maxActions = Infinity): Promise<{ view: RunView; actions: number; refused: string[] }> {
  const deadline = Date.now() + limitMs;
  const refused: string[] = [];
  let view = await c.view();
  let actions = 0;
  const pick = (list: Action[]): Action | undefined => {
    const useful = list.filter((a) => a.t !== 'tossPotion' && !(a.t === 'ready' && !a.on) && !(a.t === 'stance'));
    const plays = useful.filter((a) => a.t === 'play' || a.t === 'takeReward');
    const from = plays.length ? plays : useful;
    return from[Math.floor(Math.random() * from.length)];
  };
  while (!over(view) && actions < maxActions && Date.now() < deadline) {
    const action = pick(engine.legalActions(view as unknown as RunState, c.me.id));
    if (!action) {
      await pause(3);
      view = await c.view();
      continue;
    }
    const r = await c.act(action);
    actions++;
    if (typeof r === 'string') refused.push(`${action.t}:${r}`);
    view = typeof r === 'string' ? await c.view() : r.view;
  }
  return { view, actions, refused };
}

it('joue une partie solo complète', async () => {
  const c = await Client.player(server);
  await c.attach(await c.createLobby({ maxPlayers: 1, tank: 'rempart' }));
  const { view, actions, refused } = await bot(c, 15_000);
  expect(refused).toEqual([]);
  expect(over(view), `partie inachevée après ${actions} actions`).toBe(true);
  const { progress } = await c.next('result'); // envoyé une fois la partie en base
  const { runs } = (await c.get<{ runs: HistoryRun[] }>('/me/history')).body;
  expect(runs).toHaveLength(1);
  expect(runs[0]).toMatchObject({ tank: 'rempart', won: view.phase === 'victory', stats: view.players[0]!.stats });
  if (view.phase === 'defeat') expect(engine.ENCOUNTERS[runs[0]!.killedBy!]).toBeDefined();
  await pause(50);
  const collection = (await c.get<Collection>('/me/collection')).body;
  expect(collection.cards.every((id) => id in engine.CARDS)).toBe(true);
  expect(collection.relics.every((id) => id in engine.RELICS)).toBe(true);
  expect(collection.enemies.every((id) => id in engine.ENEMIES)).toBe(true);
  expect(collection.potions.every((id) => id in engine.POTIONS)).toBe(true);
  expect(collection.enemies.length).toBeGreaterThan(0);

  // Un compte neuf n'a jamais vu passer ce qu'il n'a pas débloqué, et la partie lui a rapporté de l'expérience.
  const locked = new Set(engine.lockedIds({}));
  expect(view.players[0]!.locked).toEqual([...locked]);
  expect([...collection.cards, ...collection.relics].filter((id) => locked.has(id))).toEqual([]);
  const { elites, bosses } = view.players[0]!.stats;
  const xp = engine.xpForRun({ floors: view.totalFloors, elites, bosses, won: view.phase === 'victory', difficulty: 0 });
  expect(progress).toMatchObject({ tank: 'rempart', xpBefore: 0, xpAfter: xp });
  expect((await c.get<{ me: Me }>('/me')).body.me.xp).toEqual({ casemate: 0, billard: 0, rempart: xp, demonteur: 0 });
});

it('joue une partie à deux sans rien révéler, malgré une coupure et un redémarrage', async () => {
  const { code, players } = await startCoop(server, 2);
  const wires = players.map((c) => {
    const lines: string[] = [];
    const tap = () => c.ws!.on('message', (d) => void lines.push(d.toString()));
    tap();
    return { lines, tap };
  });
  const starts = await Promise.all(players.map((c) => bot(c, 5_000, 8)));
  expect(starts.some((r) => over(r.view)), 'partie finie avant le redémarrage').toBe(false);
  await server.restart();
  for (const [i, c] of players.entries()) {
    await c.connect();
    wires[i]!.tap();
    c.send({ m: 'attach', code });
    await c.next('state');
  }
  const ends = await Promise.all(players.map((c) => bot(c, 12_000)));
  for (const { refused } of ends) expect(refused.filter((r) => r.endsWith('server-error'))).toEqual([]);
  expect(ends.reduce((n, r) => n + r.actions, 0)).toBeGreaterThan(5);
  expect(ends.every((r) => over(r.view)), 'partie inachevée').toBe(true);

  const seeds = await server.db.query<{ seed: string }>(`SELECT run_state ->> 'seed' AS seed FROM lobbies WHERE run_state IS NOT NULL`);
  for (const [i, { lines }] of wires.entries()) {
    const me = players[i]!.me.id;
    // Chaque coup renvoie l'état entier : il doit tenir en quelques ko sur le réseau d'un téléphone.
    const heaviest = lines.reduce((a, b) => (a.length > b.length ? a : b));
    expect(heaviest.length).toBeLessThan(40_000);
    expect(deflateRawSync(heaviest, { level: 1 }).length).toBeLessThan(8_000);
    for (const { seed } of seeds) expect(lines.join('')).not.toContain(seed);
    for (const m of lines.map((l) => JSON.parse(l) as ServerMsg)) {
      if (m.m !== 'state') continue;
      expect(Object.keys(m.view)).not.toEqual(expect.arrayContaining(['seed']));
      expect(m.view).not.toHaveProperty('rng');
      expect(m.view).not.toHaveProperty('relicPool');
      for (const p of m.view.players) {
        if (p.id !== me) for (const own of ['pending', 'locked']) expect(p).not.toHaveProperty(own);
        expect(p.pending ?? {}).not.toHaveProperty('resume');
      }
      for (const p of m.view.combat?.players ?? []) {
        if (p.playerId !== me) {
          const deck = new Set(m.view.players.find((x) => x.id === p.playerId)!.deck.map((c) => c.uid));
          expect([...p.hand, ...p.draw].filter((c) => c.id !== 'hidden' || deck.has(c.uid))).toEqual([]);
        }
        expect(p.draw.map((c) => c.id)).toEqual(p.draw.map((c) => c.id).sort());
      }
      for (const e of m.events) {
        if (e.e === 'cardAdded' && e.player !== me && (e.where === 'hand' || e.where === 'draw')) expect(e.card.id).toBe('hidden');
      }
    }
  }
});

/** Ce qu'un joueur voit de proposé ou possédé dans sa vue. */
function shown(v: RunView, id: string): string[] {
  const p = v.players.find((x) => x.id === id)!, tank = v.combat?.players.find((x) => x.playerId === id);
  return [
    ...p.deck.map((c) => c.id), ...p.relics.map((r) => r.id), ...(p.rewards ?? []).flatMap((r) => r.ids ?? []), ...(p.shop ?? []).flatMap((i) => i.id ?? []),
    ...(p.pending?.options ?? []).map((c) => c.id), ...(tank?.hand ?? []).map((c) => c.id),
  ];
}

it('sur trois actes à deux, ne propose à chacun que ce que son compte a débloqué, et ouvre le palier suivant', async () => {
  // Tanks increvables et ennemis fragiles : on traverse tous les butins, marchands, trésors et événements.
  const own = await startServer({}, {
    ...engine,
    applyAction(state, id, action) {
      const r = engine.applyAction(state, id, action);
      for (const p of r.state.combat?.players ?? []) p.unit.hp = p.unit.maxHp;
      for (const e of r.state.combat?.enemies ?? []) e.hp = Math.min(e.hp, 4);
      return r;
    },
  });
  try {
    const [host, guest] = [await Client.player(own), await Client.player(own)];
    const before = 1_000; // niveau 5
    await own.db.query(`INSERT INTO tank_progress (user_id, tank, xp) VALUES ($1, 'billard', $2)`, [guest.me.id, before]);
    const code = await host.createLobby({ maxPlayers: 2 });
    await host.attach(code);
    await guest.post(`/lobbies/${code}/join`, { tank: 'billard' });
    await guest.attach(code);
    guest.send({ m: 'lobby', op: 'ready', on: true });
    await host.next('lobby', (l) => l.lobby.players[1]?.ready === true);
    const seen = new Map([host, guest].map((c) => [c, new Set<string>()]));
    for (const c of [host, guest]) {
      c.ws!.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMsg;
        if (m.m === 'state') for (const id of shown(m.view, c.me.id)) seen.get(c)!.add(id);
      });
    }
    host.send({ m: 'lobby', op: 'start' });
    await Promise.all([host, guest].map((c) => c.next('state')));
    const ends = await Promise.all([host, guest].map((c) => bot(c, 25_000)));
    expect(ends.map((r) => r.view.phase)).toEqual(['victory', 'victory']);

    const locks = [engine.lockedIds({}), engine.lockedIds({ billard: before })];
    for (const [i, c] of [host, guest].entries()) expect(locks[i]!.filter((id) => seen.get(c)!.has(id))).toEqual([]);
    const extra = engine.unlocksBetween('billard', 0, before).flatMap((s) => [...s.cards, ...s.relics]);
    expect(extra.some((id) => seen.get(guest)!.has(id)), 'les éléments débloqués sont bien proposés').toBe(true);

    const [h, g] = [await host.next('result'), await guest.next('result')];
    expect([h.unlocked, g.unlocked]).toEqual([1, 1]);
    expect(h.progress).toMatchObject({ tank: 'casemate', xpBefore: 0, levelBefore: 1 });
    expect(g.progress).toMatchObject({ tank: 'billard', xpBefore: before, levelBefore: 5 });
    for (const { progress, run } of [h, g]) expect(progress!.xpAfter - progress!.xpBefore).toBe(engine.xpForRun({ floors: 48, elites: run.stats.elites, bosses: 3, won: true, difficulty: 0 }));
    expect((await guest.get<{ me: Me }>('/me')).body.me).toMatchObject({ unlocked: { billard: 1, casemate: 0 }, best: { billard: 0, casemate: -1 } });
  } finally {
    await own.stop();
  }
});
