/**
 * Banc d'essai du combat : son propre contenu (tanks, ennemis, cartes) et des états construits à la main, pour ne
 * dépendre ni de la partie ni du contenu du jeu. Chaque action passe par un aller-retour JSON.
 */
import { expect } from 'vitest';
import type {
  Action, CardBody, CardDef, CardType, CombatPlayer, Effect, EnemyDef, EnemyUnit, GameEvent, Hook, Mods, MoveDef, PlayerRun, PotionDef, RelicDef,
  RunState, ShotSegment, TankDef, TankId,
} from '../src/types.ts';
import { applyCombatAction, forceReadyCombat, removePlayerFromCombat, startCombat } from '../src/combat.ts';
import { EngineError } from '../src/errors.ts';
import { registerForTest } from '../src/registry.ts';

const L = (t: string): { fr: string; en: string } => ({ fr: t, en: t });
const LOOK: TankDef['look'] = { size: 'm', hull: 'boxy', turret: 'box', gun: 'short', paint: '#888888', accent: '#444444' };

function tank(id: TankId, maxHp: number, armor: number, more: Partial<TankDef> = {}): TankDef {
  return { id, name: L(id), role: L(''), pitch: L(''), signature: L(''), maxHp, armor, energy: 3, mods: {}, hooks: [], deck: [], relic: '', look: LOOK, art: '', ...more };
}
/** Les données que SPEC § 3.4 attribue aux tanks. */
const TANKS: TankDef[] = [
  tank('casemate', 72, 120, { hooks: [{ on: 'turnEnd', do: [{ op: 'status', id: 'visee', n: { per: 40, of: 'energy' }, to: 'self' }] }] }),
  tank('billard', 66, 80, { mods: { bounces: 2, bounceDmgPct: 50, bounceDmg: 2 } }),
  tank('rempart', 84, 160, { hooks: [{ on: 'turnStart', if: { k: 'stance', is: 'mobile' }, do: [{ op: 'draw', n: 1 }] }] }),
  tank('demonteur', 74, 120),
];

let serial = 0;
/** Enregistre une carte d'essai et renvoie son id. */
export function card(effects: Effect[], more: Partial<CardBody> & { type?: CardType; up?: Partial<CardBody>; rarity?: CardDef['rarity']; pool?: CardDef['pool'] } = {}): string {
  const id = `t-card-${++serial}`;
  registerForTest({
    cards: [{ id, name: L(id), pool: 'token', rarity: 'special', type: 'maneuver', cost: 0, target: 'none', effects, art: '', ...more }],
  });
  return id;
}
export const shotCard = (fx: Partial<Extract<Effect, { op: 'shot' }>>, more: Parameters<typeof card>[1] = {}): string =>
  card([{ op: 'shot', dmg: 9, pen: 140, ammo: 'apcr', ...fx }], { type: 'shot', target: 'enemy', ...more });
export function relic(more: Partial<RelicDef>): string {
  const id = `t-relic-${++serial}`;
  registerForTest({ relics: [{ id, name: L(id), rarity: 'common', art: '', ...more }] });
  return id;
}
export function potion(effects: Effect[], target: PotionDef['target'] = 'none'): string {
  const id = `t-potion-${++serial}`;
  registerForTest({ potions: [{ id, name: L(id), rarity: 'common', target, effects, art: '' }] });
  return id;
}
export const move = (id: string, effects: Effect[], intent: MoveDef['intent'] = 'attack'): MoveDef => ({ id, name: L(id), intent, effects });
/** Enregistre un ennemi. Sans précision : 100 PV, blindage 0, ne fait rien. */
export function foe(more: Partial<EnemyDef> = {}): string {
  const id = more.id ?? `t-foe-${++serial}`;
  const moves = more.moves ?? [move('wait', [], 'stunned')];
  registerForTest({
    enemies: [{ id, name: L(id), act: 1, tier: 'normal', hp: [100, 100], armor: 0, look: LOOK, art: '', ai: { kind: 'cycle', seq: moves.map((m) => m.id) }, ...more, moves }],
  });
  return id;
}
/** Un ennemi qui tire le même obus à chaque tour. */
export const gunner = (fx: Partial<Extract<Effect, { op: 'shot' }>>, more: Partial<EnemyDef> = {}): string =>
  foe({ moves: [move('fire', [{ op: 'shot', dmg: 10, pen: 990, ...fx }])], ...more });

export interface LabOptions {
  tanks?: TankId[]; enemies?: string[]; deck?: string[]; decks?: string[][]; relics?: string[]; potions?: string[]; seed?: string; difficulty?: number;
  kind?: 'combat' | 'elite' | 'boss';
}
export interface Lab { s: RunState; ev: GameEvent[] }

export function runState(o: LabOptions = {}): RunState {
  registerForTest({ tanks: TANKS });
  let uid = 1;
  const players = (o.tanks ?? ['casemate']).map((id, i): PlayerRun => {
    const def = TANKS.find((t) => t.id === id)!;
    return {
      id: `j${i + 1}`, name: `Joueur ${i + 1}`, tank: id, hp: def.maxHp, maxHp: def.maxHp, scrap: 0,
      deck: (o.decks?.[i] ?? o.deck ?? []).map((c) => ({ uid: `c${uid++}`, id: c.replace(/\+$/, ''), up: c.endsWith('+') })),
      relics: (i === 0 ? o.relics ?? [] : []).map((r) => ({ id: r })), potions: [...(i === 0 ? o.potions ?? [] : []), null], done: false, removals: 0,
      stats: { dmgDealt: 0, dmgTaken: 0, pierces: 0, ricochets: 0, bestHit: 0, kills: 0, elites: 0, bosses: 0, torn: 0, crossfires: 0, cardsPlayed: 0, scrapEarned: 0 },
    };
  });
  return {
    v: 1, seed: o.seed ?? 'banc', rng: {}, difficulty: o.difficulty ?? 0, act: 1, floor: 1, totalFloors: 1, map: { act: 1, nodes: [], bossEncounter: '' },
    nodeId: null, visited: [], phase: 'map', players, seenEncounters: [], seenEvents: [], relicPool: [], uid: uid + 100,
  };
}
export function fight(o: LabOptions = {}): Lab {
  const s = runState(o);
  const encounter = `t-meet-${++serial}`;
  registerForTest({ encounters: [{ id: encounter, act: 1, kind: 'normal', enemies: o.enemies ?? [foe()] }] });
  const ev: GameEvent[] = [];
  startCombat(s, encounter, o.kind ?? 'combat', ev);
  return { s: roundTrip(s), ev: roundTrip(ev) };
}

/** L'état et les événements doivent survivre au JSON sans rien perdre. */
export function roundTrip<T>(v: T): T {
  const copy = JSON.parse(JSON.stringify(v)) as T;
  expect(copy).toEqual(v);
  return copy;
}
type Work = (s: RunState, ev: GameEvent[]) => void;
function on(lab: Lab, work: Work): Lab {
  const s = structuredClone(lab.s);
  const ev: GameEvent[] = [];
  work(s, ev);
  return { s: roundTrip(s), ev: roundTrip(ev) };
}
export const act = (lab: Lab, action: Action, who = 'j1'): Lab => on(lab, (s, ev) => applyCombatAction(s, who, action, ev));
export const force = (lab: Lab, who = 'j1'): Lab => on(lab, (s, ev) => forceReadyCombat(s, who, ev));
export const leave = (lab: Lab, who: string): Lab => on(lab, (s, ev) => {
  removePlayerFromCombat(s, who, ev);
  s.players = s.players.filter((p) => p.id !== who);
});
/** Modifie l'état à la main, pour poser une situation. */
export const tweak = (lab: Lab, f: (s: RunState) => void): Lab => on(lab, f);

export const seat = (lab: Lab, who = 'j1'): CombatPlayer => lab.s.combat!.players.find((p) => p.playerId === who)!;
export const mate = (lab: Lab, who = 'j1'): PlayerRun => lab.s.players.find((p) => p.id === who)!;
export const enemy = (lab: Lab, n = 1): EnemyUnit => lab.s.combat!.enemies.find((e) => e.id === `e:${n}`)!;

/** Joue la première carte de la main qui porte cet id. */
export function play(lab: Lab, id: string, target?: string, who = 'j1'): Lab {
  const found = seat(lab, who).hand.find((c) => c.id === id);
  if (!found) throw new Error(`${id} n'est pas en main`);
  return act(lab, { t: 'play', card: found.uid, ...(target ? { target } : {}) }, who);
}
/** Tous les joueurs en vie se déclarent prêts : fin du tour, tour ennemi, tour suivant. */
export function endTurn(lab: Lab): Lab {
  const ev: GameEvent[] = [];
  let now = lab;
  for (const p of lab.s.combat!.players) {
    if (!p.unit.alive || seat(now, p.playerId).ready) continue;
    now = act(now, { t: 'ready', on: true }, p.playerId);
    ev.push(...now.ev);
  }
  return { s: now.s, ev };
}
export function pick(lab: Lab, n: number | string[], who = 'j1'): Lab {
  const pending = mate(lab, who).pending!;
  return act(lab, { t: 'choose', id: pending.id, uids: typeof n === 'number' ? [pending.options[n]!.uid] : n }, who);
}

export const segments = (lab: Lab): ShotSegment[] => lab.ev.flatMap((e) => (e.e === 'shot' ? e.segments : []));
export const events = <K extends GameEvent['e']>(lab: Lab, kind: K): Extract<GameEvent, { e: K }>[] =>
  lab.ev.filter((e): e is Extract<GameEvent, { e: K }> => e.e === kind);
export const code = (f: () => unknown): string => {
  try { f(); } catch (e) { if (e instanceof EngineError) return e.code; throw e; }
  return 'accepté';
};
export const power = (hook: Hook): Effect => ({ op: 'power', hook });
export const mods = (m: Mods): Effect => ({ op: 'mod', mods: m });
/** Cherche une graine qui donne le résultat voulu : pour tester les deux issues d'un jet sans toucher au moteur. */
export function withSeed(make: (seed: string) => Lab, ok: (lab: Lab) => boolean): Lab {
  for (let i = 0; i < 400; i++) {
    const lab = make(`graine-${i}`);
    if (ok(lab)) return lab;
  }
  throw new Error('aucune graine ne convient');
}
