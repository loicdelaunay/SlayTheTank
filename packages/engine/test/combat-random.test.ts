/**
 * Combats joués au hasard avec tout le contenu du jeu : aucune exception, un état toujours cohérent, des événements qui
 * racontent tout ce qui arrive, et la même histoire quand on rejoue la même graine.
 */
import { describe, expect, it } from 'vitest';
import type { Action, CombatPlayer, GameEvent, RunState, TankId, Unit } from '../src/types.ts';
import { applyCombatAction, combatOutcome, forceReadyCombat, legalCombatActions, startCombat } from '../src/combat.ts';
import { cardNumbers, previewIntent, previewShot } from '../src/preview.ts';
import { CARDS, ENCOUNTERS, POTIONS, RELICS, TANKS, isUpgradable } from '../src/registry.ts';
import { chance, int, pick, shuffle } from '../src/rng.ts';
import { viewFor } from '../src/view.ts';

/** COMBATS=2000 npx vitest run test/combat-random.test.ts pour une fouille plus longue. */
const COMBATS = Number(process.env.COMBATS ?? 80);
const IDS: TankId[] = ['casemate', 'billard', 'rempart', 'demonteur'];

function randomRun(seed: string): { s: RunState; encounter: string } {
  const dice = { seed, rng: {} };
  const n = int(dice, 'setup', 1, 4);
  let uid = 1;
  const s: RunState = {
    v: 1, seed, rng: {}, difficulty: int(dice, 'setup', 0, 10), act: 1, floor: 1, totalFloors: 1, map: { act: 1, nodes: [], bossEncounter: '' }, nodeId: null,
    visited: [], phase: 'map', seenEncounters: [], seenEvents: [], relicPool: [], uid: 1000,
    players: shuffle(dice, 'setup', IDS).slice(0, n).map((tank, i) => ({
      id: `j${i}`, name: tank, tank, hp: int(dice, 'setup', 20, TANKS[tank].maxHp), maxHp: TANKS[tank].maxHp, scrap: 0,
      deck: shuffle(dice, 'setup', Object.keys(CARDS)).slice(0, int(dice, 'setup', 8, 30)).map((id) => ({ uid: `c${uid++}`, id, up: chance(dice, 'setup', 40) && isUpgradable({ id, up: false }) })),
      relics: shuffle(dice, 'setup', Object.keys(RELICS)).slice(0, int(dice, 'setup', 0, 12)).map((id) => ({ id })),
      potions: shuffle(dice, 'setup', Object.keys(POTIONS)).slice(0, 3), done: false, removals: 0,
      stats: { dmgDealt: 0, dmgTaken: 0, pierces: 0, ricochets: 0, bestHit: 0, kills: 0, elites: 0, bosses: 0, torn: 0, crossfires: 0, cardsPlayed: 0, scrapEarned: 0 },
    })),
  };
  return { s, encounter: pick(dice, 'setup', Object.keys(ENCOUNTERS))! };
}

const unitsOf = (s: RunState): Unit[] => [...s.combat!.players.map((p) => p.unit), ...s.combat!.enemies];

/** Rejoue les événements sur les unités d'avant : il ne doit rien manquer. */
function replay(before: Unit[], ev: GameEvent[]): Map<string, Unit> {
  const units = new Map(before.map((u) => [u.id, structuredClone(u)]));
  for (const e of ev) {
    if (e.e === 'shot') {
      for (const x of e.segments) {
        const u = units.get(x.to);
        if (u) { u.hp -= x.dmg; u.plating -= x.absorbed; }
      }
    }
    if (!('unit' in e)) continue;
    const u = units.get(e.unit);
    if (!u) continue;
    switch (e.e) {
      case 'damage': u.hp -= e.n; u.plating -= e.absorbed; break;
      case 'heal': u.hp += e.n; break;
      case 'plating': u.plating += e.n; break;
      case 'armor': u.armor += e.n; break;
      case 'status': { const n = (u.statuses[e.id] ?? 0) + e.n; if (n === 0) delete u.statuses[e.id]; else u.statuses[e.id] = n; break; }
      case 'death': u.alive = false; u.plating = 0; break;
      case 'escape': u.alive = false; break;
      default: break;
    }
  }
  return units;
}
const visible = (u: Unit) => ({ id: u.id, hp: u.hp, plating: u.plating, armor: u.armor, statuses: u.statuses, alive: u.alive });

const whole = (n: number, min = 0): boolean => Number.isInteger(n) && n >= min && !Object.is(n, -0);
function checkPlayer(s: RunState, p: CombatPlayer): void {
  const run = s.players.find((x) => x.id === p.playerId)!;
  expect(run.hp).toBe(p.unit.hp);
  expect(whole(p.energy) && whole(p.parts)).toBe(true);
  expect(p.hand.length).toBeLessThanOrEqual(10);
  const uids = [...p.hand, ...p.draw, ...p.discard, ...p.exhaust].map((c) => c.uid);
  expect(new Set(uids).size).toBe(uids.length);
}
function check(s: RunState): void {
  const c = s.combat!;
  for (const u of unitsOf(s)) {
    if (!(whole(u.hp) && u.hp <= u.maxHp && whole(u.armor) && whole(u.plating))) throw new Error(`unité incohérente : ${JSON.stringify(u)}`);
    if (u.alive !== u.hp > 0 && u.side === 'player') throw new Error(`vie incohérente : ${JSON.stringify(u)}`);
    if (u.alive && u.hp <= 0) throw new Error('mort-vivant');
    for (const [id, n] of Object.entries(u.statuses)) if (!Number.isInteger(n) || n === 0 || (n < 0 && id !== 'puissance' && id !== 'calibrage')) throw new Error(`${id} = ${n}`);
  }
  expect(c.enemies.filter((e) => e.alive).length).toBeLessThanOrEqual(5);
  for (const p of c.players) checkPlayer(s, p);
}

/** Joue un combat au hasard ; renvoie l'histoire complète. */
function playOut(seed: string, inspect: boolean, maxActions = 260): { s: RunState; log: string[]; turns: number } {
  const { s: start, encounter } = randomRun(seed);
  const dice = { seed: `${seed}/joueurs`, rng: {} };
  const log: string[] = [];
  let s = start;
  let ev: GameEvent[] = [];
  startCombat(s, encounter, ENCOUNTERS[encounter]!.kind === 'boss' ? 'boss' : 'combat', ev);
  log.push(JSON.stringify(ev));
  if (inspect) check(s);
  for (let i = 0; i < maxActions && !combatOutcome(s); i++) {
    const options: [string, Action][] = s.players.flatMap((p) => legalCombatActions(s, p.id).filter((a) => a.t !== 'tossPotion' && !(a.t === 'ready' && !a.on)).map((a): [string, Action] => [p.id, a]));
    if (options.length === 0) throw new Error('plus personne ne peut agir');
    // Finir le tour reste rare tant qu'il y a mieux à faire.
    const busy = options.filter(([, a]) => a.t !== 'ready');
    const [who, action] = pick(dice, 'choice', busy.length > 0 && !chance(dice, 'choice', 12) ? busy : options)!;
    const copy = JSON.parse(JSON.stringify(s)) as RunState;
    if (inspect) {
      expect(copy).toEqual(s);
      const view = viewFor(s, who);
      const numbers = s.combat!.players.find((p) => p.playerId === who)!.hand[0];
      if (numbers) cardNumbers(view, who, numbers);
      for (const e of s.combat!.enemies) previewIntent(view, e.id);
      if (action.t === 'play') previewShot(view, who, action.card, action.target);
      if (action.t === 'potion') previewShot(view, who, { potion: action.slot }, action.target);
      expect(s).toEqual(copy);
    }
    ev = [];
    const forced = chance(dice, 'choice', 2);
    if (forced) forceReadyCombat(copy, who, ev); else applyCombatAction(copy, who, action, ev);
    if (inspect) {
      check(copy);
      const told = replay(unitsOf(s), ev);
      for (const u of unitsOf(copy)) if (told.has(u.id)) expect(visible(told.get(u.id)!)).toEqual(visible(u));
    }
    log.push(`${who} ${forced ? 'forcé' : JSON.stringify(action)} ${JSON.stringify(ev)}`);
    s = copy;
  }
  return { s, log, turns: s.combat!.turn };
}

describe('combats au hasard', () => {
  it(`${COMBATS} combats sans exception ni incohérence, événements complets`, () => {
    const ends = { won: 0, lost: 0, open: 0 };
    for (let i = 0; i < COMBATS; i++) {
      try {
        ends[combatOutcome(playOut(`hasard-${i}`, true).s) ?? 'open']++;
      } catch (e) {
        throw new Error(`graine hasard-${i} : ${(e as Error).message}`, { cause: e });
      }
    }
    expect(ends.won).toBeGreaterThan(COMBATS / 20);
    expect(ends.lost).toBeGreaterThan(COMBATS / 20);
  }, 600_000);
  it('même graine, mêmes actions : même histoire et même état', () => {
    for (let i = 0; i < 15; i++) {
      const a = playOut(`double-${i}`, false);
      const b = playOut(`double-${i}`, false);
      expect(b.log).toEqual(a.log);
      expect(b.s).toEqual(a.s);
    }
  });
});
