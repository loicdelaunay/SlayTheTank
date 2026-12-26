import { deflateRawSync } from 'node:zlib';
import * as engine from '@angle-mort/engine';
import type { Action, RunState, RunView } from '@angle-mort/engine';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Collection, HistoryRun, ServerMsg } from '../src/protocol.ts';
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
        if (p.id !== me) expect(p).not.toHaveProperty('pending');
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
