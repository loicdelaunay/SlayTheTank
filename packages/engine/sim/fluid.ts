/**
 * Modèle fluide d'un combat : au lieu de tirer des cartes et des dés, il fait couler des moyennes. Un paquet devient un débit par tour
 * (dégâts selon le blindage visé, Renfort, montée en puissance), un ennemi devient une menace par tour, et le combat se déroule en
 * quelques microsecondes. Il répond à une seule question : combien de PV ce combat va-t-il encore coûter ?
 *
 * Le tacticien s'en sert pour comparer deux fins de tour, le stratège pour comparer deux paquets. Il ne lit que ce qu'un joueur voit.
 */
import type {
  CardInst, Cond, Counter, Effect, EnemyDef, Hook, Mods, RelicInst, StatusId, TankId, Trigger, TurretKind, Val,
} from '../src/types.ts';
import { AMMO, byPlayers, COOP, MINE, OVERDRIVE, overdriveStep, SHOT, TANK_RULE, TURRET } from '../src/balance.ts';
import { enemyScaling } from '../src/difficulty.ts';
import { cardBody, cardDef, enemyDef, relicDef, tankDef } from '../src/registry.ts';
import { TUNING } from './tuning.ts';

export const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);
const odds = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);
/** Le modèle compte le blindage et la PEN en points de 20 mm : un ricochet en use un. */
export const POINT = 20;
const LOST = (SHOT.chancePerMm * POINT) / 100;
const chance = (pen: number, armor: number): number => odds(1 - LOST * Math.max(0, armor - pen));
const over = (pen: number, armor: number): number => Math.max(0, Math.floor(((pen - armor) * POINT) / SHOT.overStep));
const IN_MM: ReadonlySet<string> = new Set(['pen', 'flankPen', 'bouncePen', 'tearOnRicochet', 'tearOnPierce', 'armor', 'wear']);

// ─── Résumé d'une suite d'effets ──────────────────────────────────────────────────────────────────
export interface Shell {
  dmg: number; pen: number; hits: number; all: boolean;
  keep: number; add: number; bounces: number; bouncePen: number;
  ammo: NonNullable<Extract<Effect, { op: 'shot' }>['ammo']>;
  flank: boolean; force: number | undefined; through: boolean; tearR: number; tearP: number;
}
/** Grandeurs cumulées par une carte, un déclencheur ou une action, en moyenne. */
const FLOWS = [
  'direct', 'directAll', 'block', 'tear', 'tearAll', 'power', 'aim', 'sight', 'armor', 'armorTurn', 'draw', 'energy', 'heal', 'parts',
  'weld', 'spikes', 'smoke', 'brace', 'varnish', 'crack', 'jam', 'blind', 'detrack', 'fire', 'fireAll', 'hurt', 'junk', 'misc', 'mine', 'mineAll', 'cadence', 'elan', 'grow',
] as const;
type Flow = (typeof FLOWS)[number];
export type Flows = Record<Flow, number>;
export interface Digest { flows: Flows; shells: Shell[]; hooks: HookDigest[]; mods: Mods }
export interface HookDigest { on: Trigger; every: number; cap: number; once: boolean; odds: number; of: 'any' | 'shot' | 'maneuver' | 'system'; d: Digest }

const noFlows = (): Flows => Object.fromEntries(FLOWS.map((k) => [k, 0])) as Flows;
export const newDigest = (): Digest => ({ flows: noFlows(), shells: [], hooks: [], mods: {} });

/** Compteurs moyens au moment où une carte se joue. */
export type Typical = Partial<Record<Counter, number>>;
const TYPICAL: Typical = {
  hand: 3, draw: 8, discard: 6, exhaust: 2, cardsThisTurn: 2.5, shotsThisTurn: 1.7, piercesThisTurn: 1, ricochetsThisTurn: 0.8,
  piercesThisCombat: 5, ricochetsThisCombat: 5, tornThisTurn: 30, tornThisCombat: 140, armor: 120, plating: 6, parts: 4, energy: 1, hp: 45,
  missingHp: 25, turn: 3, enemies: 1.8, allies: 0, relics: 5, x: 3, turrets: 1.5, minesThisCombat: 6, targetArmor: 100, targetPlating: 3, targetMissingHp: 20,
  'self:visee': 60, 'self:reactif': 2, 'self:puissance': 1, 'target:incendie': 4, 'target:mine': 3, 'target:breche': 3,
};
const typicalOf = (v: Val, t: Typical): number =>
  (typeof v === 'number' ? v : clamp((v.base ?? 0) + v.per * (t[v.of] ?? TYPICAL[v.of] ?? 0), 0, v.max ?? Infinity));

function oddsOf(c: Cond, t: Typical): number {
  switch (c.k) {
    case 'counter': {
      const n = t[c.of] ?? TYPICAL[c.of] ?? 0;
      if (c.gte !== undefined && c.gte <= 0) return 1;
      const low = c.gte === undefined ? 1 : odds(0.5 + 0.35 * (n - c.gte + 0.5));
      const high = c.lte === undefined ? 1 : odds(0.5 + 0.35 * (c.lte - n + 0.5));
      return Math.min(low, high);
    }
    case 'cardType': case 'cardCost': return 1; // compté par la fréquence du déclencheur
    case 'stance': return 0.5;
    case 'lastShot': return 0.5;
    case 'targetIntent': return 0.35;
    case 'targetTouchedByAlly': return (t.allies ?? 0) > 0 ? 0.75 : 0;
    case 'solo': return (t.allies ?? 0) > 0 ? 0 : 1;
    case 'not': return 1 - oddsOf(c.c, t);
    case 'all': return c.cs.reduce((p, x) => p * oddsOf(x, t), 1);
    case 'any': return 1 - c.cs.reduce((p, x) => p * (1 - oddsOf(x, t)), 1);
  }
}

const SELF_FLOW: Partial<Record<StatusId, Flow>> = {
  cadence: 'cadence', elan: 'elan', puissance: 'power', calibrage: 'aim', visee: 'sight', reactif: 'spikes', fumigene: 'smoke', vernis: 'varnish', soudure: 'weld', blocage: 'brace',
};
const FOE_FLOW: Partial<Record<StatusId, Flow>> = { fissure: 'crack', enraye: 'jam', aveugle: 'blind', dechenille: 'detrack', incendie: 'fire', mine: 'mine' };
/** PV que coûte environ un point d'altération négative posée sur soi. */
const SELF_HARM: Partial<Record<StatusId, number>> = { fissure: 2, enraye: 2, dessoude: 1, dechenille: 2.5, aveugle: 2 };

/** Ajoute à `d` les effets, vus par celui qui agit, avec le poids `w`. */
export function digest(effects: readonly Effect[] | undefined, t: Typical, w = 1, d = newDigest(), x?: number): Digest {
  const val = (v: Val): number => (x !== undefined && typeof v !== 'number' && v.of === 'x' ? clamp((v.base ?? 0) + v.per * x, 0, v.max ?? Infinity) : typicalOf(v, t));
  const f = d.flows;
  const allies = t.allies ?? 0;
  for (const e of effects ?? []) {
    switch (e.op) {
      case 'shot': {
        const m = e.mods ?? {};
        const hits = val(e.hits ?? 1) * w;
        if (hits <= 0) break;
        d.shells.push({
          ammo: e.ammo ?? 'ap', dmg: val(e.dmg), pen: val(e.pen) / POINT, hits, all: e.to === 'foes', keep: (m.bounceDmgPct ?? 0) / 100, add: m.bounceDmg ?? 0, bounces: m.bounces ?? 0,
          bouncePen: (m.bouncePen ?? 0) / POINT, flank: m.flank ?? false, force: m.force === undefined ? undefined : m.force === 'pierce' ? 1 : 0,
          through: m.through ?? false, tearR: (m.tearOnRicochet ?? 0) / POINT, tearP: (m.tearOnPierce ?? 0) / POINT,
        });
        if (e.ammo === 'fire') f[e.to === 'foes' ? 'fireAll' : 'fire'] += hits * (AMMO.fire.burn + 1.2);
        digest(e.onPierce, t, hits * 0.65, d, x);
        digest(e.onRicochet, t, hits * 0.45, d, x);
        digest(e.onKill, t, w * 0.25, d, x);
        break;
      }
      case 'damage':
        if (e.to === 'self') f.hurt += w * val(e.n);
        else if (e.to === 'foes') f.directAll += w * val(e.n);
        else f.direct += w * val(e.n);
        break;
      case 'plating':
        if (e.to === 'self' || e.to === 'target') f.block += w * val(e.n) * (e.to === 'target' && allies > 0 ? 0.85 : 1);
        else f.block += w * val(e.n) * ((e.to === 'team' ? 1 : 0) + allies * 0.85);
        break;
      case 'armor': {
        const n = val(e.n) / POINT;
        const mine = e.to === 'self' || e.to === 'team' || e.to === 'allies' || e.to === 'target';
        if (typeof e.n === 'number' && e.n < 0) { if (mine) f.armor += w * n; else f.tear -= w * n; } else if (e.dur === 'combat') f.armor += w * n; else f.armorTurn += w * n;
        break;
      }
      case 'tear': if (e.to === 'foes') f.tearAll += (w * val(e.n)) / POINT; else f.tear += (w * val(e.n)) / POINT; break;
      case 'status': {
        const n = (val(e.n) * w) / (e.id === 'visee' || e.id === 'calibrage' ? POINT : 1);
        const own = e.to === 'self' || e.to === 'team' || e.to === 'allies';
        if (e.id === 'reparation') { if (own) f.heal += (w * val(e.n) * (val(e.n) + 1)) / 2; break; }
        if (own) {
          const flow = SELF_FLOW[e.id];
          if (flow) f[flow] += n * (e.to === 'team' ? 1 + allies : 1);
          else if (e.id === 'incendie') f.hurt += (w * val(e.n) * (val(e.n) + 1)) / 2;
          else f.hurt += n * (SELF_HARM[e.id] ?? 1);
        } else {
          const flow = FOE_FLOW[e.id];
          if (e.id === 'mine') f[e.to === 'foes' ? 'mineAll' : 'mine'] += n;
          else if (e.id === 'incendie') { if (e.to === 'foes') f.fireAll += n; else f.fire += n; } else if (flow) f[flow] += n * (e.to === 'foes' ? 1.5 : 1);
        }
        break;
      }
      case 'cleanse': f.misc += 2.5 * w; break;
      case 'heal': f.heal += w * val(e.n); break;
      case 'loseHp': f.hurt += w * val(e.n); break;
      case 'draw': f.draw += w * val(e.n) * (e.to === 'team' ? 1 + allies * 0.8 : 1); break;
      case 'energy': f.energy += w * val(e.n) * (e.to === 'team' ? 1 + allies * 0.8 : 1); break;
      case 'parts': f.parts += w * val(e.n); break;
      case 'spendParts': {
        const p = odds((t.parts ?? TYPICAL.parts ?? 0) / (e.n + 1));
        digest(e.then, t, w * p, d, x);
        digest(e.else, t, w * (1 - p), d, x);
        f.parts -= w * p * e.n;
        break;
      }
      case 'spendAllParts': {
        const n = t.parts ?? TYPICAL.parts ?? 0;
        digest(e.then, t, w, d, n);
        f.parts -= w * n;
        break;
      }
      case 'addCard':
        if (cardDef(e.card).type === 'malus') f.junk += w * (e.n ?? 1);
        else f.draw += w * (e.n ?? 1);
        break;
      case 'handPick':
        f.misc += w * e.n * ({ exhaust: 0.8, discard: -0.8, upgrade: 2, retain: 1, toDrawTop: 0.3, copy: 3, free: 0 }[e.action]);
        if (e.action === 'free') f.energy += w * 1.3 * e.n;
        break;
      case 'pilePick': f.draw += w * 1.2 * e.n; break;
      case 'discover': f.draw += w; if (e.free) f.energy += w * 1.3; break;
      case 'power': d.hooks.push(digestHook(e.hook, t, w)); break;
      case 'mod': addMods(d.mods, e.mods, w); break;
      case 'if': {
        const p = oddsOf(e.c, t);
        digest(e.then, t, w * p, d, x);
        digest(e.else, t, w * (1 - p), d, x);
        break;
      }
      case 'repeat': digest(e.do, t, w * val(e.n), d, x); break;
      case 'turret': for (let k = e.n ?? 1; k > 0; k--) d.hooks.push(turretHook(e.kind, (e.level === undefined ? TURRET[e.kind].level : val(e.level)) + 2 * TURRET[e.kind].grow, w)); break;
      case 'turretGrow': f.grow += w * (e.times ? 5 : val(e.n)); break;
      case 'turretFire': f.direct += w * 8 * (t.turrets ?? TYPICAL.turrets ?? 0); break;
      case 'detonate': break;
      case 'stance': case 'summon': case 'escape': break;
    }
  }
  return d;
}

/** Une tourelle, vue comme un déclencheur de fin de tour. */
export function turretHook(kind: TurretKind, level: number, w = 1): HookDigest {
  const d = newDigest(), shell = { keep: 0, add: 0, bounces: 0, bouncePen: 0, flank: false, force: undefined, through: false, tearR: 0, tearP: 0, all: false };
  if (kind === 'gatling') d.shells.push({ ...shell, ammo: 'mg', dmg: TURRET.gatling.dmg, pen: TURRET.gatling.pen / POINT, hits: level });
  else if (kind === 'mortier') d.shells.push({ ...shell, ammo: 'he', dmg: level, pen: TURRET.mortier.pen / POINT, hits: 1 });
  else if (kind === 'chalumeau') d.flows.fire = level;
  else d.flows.block = level;
  return { on: 'turnEnd', every: 1, cap: Infinity, once: false, odds: w, of: 'any', d };
}
function addMods(to: Mods, from: Mods, w = 1): void {
  const out = to as Record<string, number>;
  for (const [k, n] of Object.entries(from)) if (typeof n === 'number') out[k] = (out[k] ?? 0) + (n * w) / (IN_MM.has(k) ? POINT : 1);
}

function typeIn(c: Cond | undefined): HookDigest['of'] {
  if (!c) return 'any';
  if (c.k === 'cardType' && c.is !== 'malus') return c.is;
  if (c.k === 'all') return c.cs.map(typeIn).find((x) => x !== 'any') ?? 'any';
  return 'any';
}
export function digestHook(h: Hook, t: Typical, w = 1): HookDigest {
  const once = h.onTurn !== undefined || h.perCombat === 1;
  return {
    on: h.on, every: h.every ?? 1, cap: h.perTurn ?? Infinity, once, of: typeIn(h.if),
    odds: w * (h.if ? oddsOf(h.if, t) : 1), d: digest(h.do, { ...t, x: h.on === 'tear' ? POINT : 1 }),
  };
}

// ─── Débit d'un paquet ────────────────────────────────────────────────────────────────────────────
interface CardFlow { d: Digest; cost: number; once: boolean; type: string; /** Ce que la carte installe pour le reste du combat. */ engines: HookDigest[] }
/** Ce qu'un joueur produit par tour. */
export interface Output {
  focus: number; spill: number; ricochets: number; pierces: number; block: number; tear: number; heal: number; hurt: number;
  power: number; aim: number; armor: number; armorTurn: number; weld: number; parts: number; fire: number;
  cards: number; shots: number; energyLeft: number;
  /** Brèches laissées, mines posées, bonus durables. */
  holes: number; mines: number; minesAll: number; cadence: number; grow: number;
}
export interface Kit {
  tank: TankId;
  cards: CardFlow[];
  hooks: HookDigest[];
  /** Déclencheurs qui n'existeront qu'une fois leur Système tiré et joué. */
  engines: HookDigest[];
  mods: Mods;
  energy: number;
  draw: number;
  /** Bonus en cours, hors `mods`. */
  power: number;
  aim: number;
  cadence: number;
  memo: Map<number, Output>;
}

/** Modificateurs gagnés pendant le combat, ramenés à ce qu'ils rapportent par tour. */
function engineOf(m: Mods): HookDigest[] {
  const d = newDigest();
  d.flows.direct = (m.pen ?? 0) * 3 + (m.dmg ?? 0) * 2.4 + (m.breachPct ?? 0) * 0.5 + (m.overpenPct ?? 0) * 0.15 + (m.mineDmg ?? 0) * 2 + (m.keepFire ?? 0) * 6 + (m.pierceBounces ?? 0) * 14 + (m.bounceDmg ?? 0) * 1.3 + (m.bouncePen ?? 0) * 0.6 + (m.bounces ?? 0) * 0.8
    + (m.bounceDmgPct ?? 0) * 0.05 + (m.tearOnRicochet ?? 0) * 2.5 + (m.tearOnPierce ?? 0) * 3;
  d.flows.block = (m.platingKept ?? 0) * 0.35 - (m.wear ?? 0) * 2.5;
  d.flows.energy = m.energy ?? 0;
  d.flows.draw = m.draw ?? 0;
  const useful = d.flows.direct || d.flows.block || d.flows.energy || d.flows.draw;
  return useful ? [{ on: 'turnStart', every: 1, cap: Infinity, once: false, of: 'any', odds: 1, d }] : [];
}
const cardFlows = new Map<string, CardFlow>();
export function cardFlow(card: Pick<CardInst, 'id' | 'up'>, t: Typical, key: string): CardFlow {
  const id = `${card.id}${card.up ? '+' : ''}|${key}`;
  let flow = cardFlows.get(id);
  if (!flow) {
    const body = cardBody(card);
    const type = cardDef(card.id).type;
    const d = digest(body.effects, t);
    for (const h of body.inHand ?? []) { // une Panne pèse tant qu'elle est en main
      const inner = digestHook(h, t).d.flows;
      d.flows.hurt += inner.hurt + 2.5 * Math.max(0, -inner.armor) + 2.5 * inner.junk;
      d.flows.block += inner.block;
    }
    flow = {
      d, cost: body.cost === 'X' ? 3 : body.cost === 'unplayable' ? 99 : body.cost,
      once: (body.exhaust ?? false) || type === 'system' || (body.ethereal ?? false), type,
      engines: [...d.hooks.filter((h) => !h.once), ...engineOf(d.mods)],
    };
    cardFlows.set(id, flow);
  }
  return flow;
}

const TANK_TYPICAL: Record<TankId, Typical> = {
  casemate: { 'self:visee': 90 }, billard: { ricochetsThisTurn: 2.5, ricochetsThisCombat: 10, shotsThisTurn: 2, cardsThisTurn: 3 },
  rempart: { armor: 180, plating: 11, 'self:reactif': 3 }, demonteur: { parts: 4, tornThisTurn: 50, tornThisCombat: 200, 'target:incendie': 6 },
};
export function typicalFor(tank: TankId, allies: number): { t: Typical; key: string } {
  return { t: { ...TANK_TYPICAL[tank], allies }, key: `${tank}${allies}` };
}

const relicHooks = new Map<string, HookDigest[]>();
function hooksOfRelic(id: string, tank: TankId, allies: number): HookDigest[] {
  const { t, key } = typicalFor(tank, allies);
  const k = `${id}|${key}`;
  let list = relicHooks.get(k);
  if (!list) { list = (relicDef(id).hooks ?? []).map((h) => digestHook(h, t)); relicHooks.set(k, list); }
  return list;
}

export interface KitOptions {
  tank: TankId; cards: readonly Pick<CardInst, 'id' | 'up'>[]; relics: readonly Pick<RelicInst, 'id'>[]; allies: number;
  /** En combat : modificateurs, pouvoirs et altérations acquis. */
  mods?: Mods; powers?: readonly Hook[]; power?: number; aim?: number; energy?: number; draw?: number;
}
const powerDigests = new WeakMap<Hook, HookDigest>();
export function makeKit(o: KitOptions): Kit {
  const def = tankDef(o.tank);
  const { t, key } = typicalFor(o.tank, o.allies);
  const mods: Mods = {};
  addMods(mods, def.mods);
  const hooks: HookDigest[] = def.hooks.map((h) => digestHook(h, t));
  for (const r of o.relics) {
    const m = relicDef(r.id).mods;
    if (m) addMods(mods, m);
    hooks.push(...hooksOfRelic(r.id, o.tank, o.allies));
  }
  if (o.mods) addMods(mods, o.mods);
  for (const h of o.powers ?? []) {
    let d = powerDigests.get(h);
    if (!d) { d = digestHook(h, t); powerDigests.set(h, d); }
    hooks.push(d);
  }
  const cards = o.cards.map((c) => cardFlow(c, t, key));
  return {
    tank: o.tank, cards, engines: cards.flatMap((c) => (c.cost >= 99 ? [] : c.engines)), hooks: hooks.filter((h) => h.on !== 'combatStart' && h.on !== 'combatWon'), mods,
    energy: def.energy + (mods.energy ?? 0) + (o.energy ?? 0), draw: 5 + (mods.draw ?? 0) + (o.draw ?? 0), power: o.power ?? 0, aim: o.aim ?? 0, cadence: 0, memo: new Map(),
  };
}

/** Effet moyen d'un tir contre un blindage : cible visée (focus), voisins (spill), ricochets. */
interface Volley { focus: number; spill: number; ricochets: number; pierces: number; tear: number; holes: number }
export function volley(s: Shell, armor: number, foes: number, k: Pick<Kit, 'tank' | 'mods' | 'power' | 'aim' | 'cadence'>, out: Volley): void {
  const m = k.mods;
  const near = Math.min(armor, 5); // blindage supposé d'un voisin
  const front = s.flank ? Math.floor(armor / 2) : armor;
  const pen = s.pen + k.aim + (m.pen ?? 0) + (s.flank ? m.flankPen ?? 0 : 0);
  const p = s.force ?? chance(pen, front);
  const dmg = Math.max(0, s.dmg + k.power + (m.dmg ?? 0));
  const deep = (armorHit: number, penHit: number): number => (s.ammo === 'ap' ? 1 + over(penHit, armorHit) * (SHOT.overPct + (m.overpenPct ?? 0)) / 100 : 1);
  const hits = (s.hits + (s.ammo === 'mg' ? k.cadence : 0)) * (s.all ? Math.max(1, foes) : 1);
  const solid = s.ammo !== 'he' && s.ammo !== 'heat';
  const focusShare = s.all ? 1 / Math.max(1, foes) : 1;
  const direct = hits * dmg * (p * deep(front, pen) + (s.ammo === 'he' ? (1 - p) * AMMO.he.grazePct / 100 : 0));
  if (s.ammo !== 'mg') out.holes += hits * p * (s.ammo === 'heat' ? AMMO.heat.breaches : 1);
  out.focus += direct * focusShare;
  out.spill += direct * (1 - focusShare);
  out.pierces += hits * p;
  out.ricochets += hits * (1 - p);
  out.tear += hits * focusShare * ((s.ammo === 'he' ? AMMO.he.tear / POINT : 0) + (1 - p) * ((s.ammo === 'mg' ? SHOT.wearSmall / POINT : 1) + s.tearR + (m.tearOnRicochet ?? 0)) + p * (s.tearP + (m.tearOnPierce ?? 0)));
  // Traversée : d'office, ou à 100 % pour le Casemate.
  const passes = s.through ? p : k.tank === 'casemate' && solid && pen - front >= TANK_RULE.casemate.throughMargin / POINT ? 1 : 0;
  if (passes > 0 && foes > 1) out.spill += hits * passes * dmg * chance(pen, near) * deep(near, pen);
  // Rebonds, de proche en proche sur les Flancs.
  const same = foes <= 1;
  if (!solid || (same && k.tank !== 'billard')) return;
  const keep = Math.max(s.keep, SHOT.bounceDmgPct / 100 + (m.bounceDmgPct ?? 0) / 100);
  let left = SHOT.bounces + s.bounces + (m.bounces ?? 0);
  let reach = 1 - p;
  let d = dmg;
  let bp = pen + (m.flankPen ?? 0);
  const side = Math.floor((same ? Math.max(0, armor - 1) : near) / 2);
  let again = m.pierceBounces ?? 0;
  if (again > 0) reach += p;
  while (left-- > 0 && reach > 0.02) {
    d = d * keep + s.add + (m.bounceDmg ?? 0);
    bp += s.bouncePen + (m.bouncePen ?? 0);
    const q = chance(bp, side);
    const hit = hits * reach * q * d * deep(side, bp);
    if (s.ammo !== 'mg') out.holes += hits * reach * q * 0.6;
    if (same) { out.focus += hit; out.tear += hits * reach * (1 - q); } else { out.focus += hit * 0.35; out.spill += hit * 0.65; }
    out.pierces += hits * reach * q;
    out.ricochets += hits * reach * (1 - q);
    again--;
    if (again <= 0) reach *= 1 - q;
  }
}

/** Valeur, en dégâts, d'un point de chaque grandeur pour choisir quoi jouer. */
const PLAY_WORTH: Partial<Record<Flow, number>> = {
  tear: 1.8, tearAll: 2.6, power: 6, aim: 4, sight: 0.8, armor: 6, armorTurn: 1.6, mine: 8, mineAll: 13, cadence: 12, elan: 2.2, grow: 9, draw: 2.6, energy: 4, heal: 1.2, parts: 0.9, weld: 5, spikes: 2, smoke: 4,
  brace: 3, varnish: 1.5, crack: 3, jam: 2.5, blind: 2.5, detrack: 2.5, hurt: -1.1, junk: -2.5, misc: 1,
};

/** Main moyenne : chaque carte y est avec la probabilité pioche / paquet ; on dépense l'énergie du meilleur rapport au moins bon. */
export function outputOf(k: Kit, armorNow: number, foes: number, lean: number, played = 0): Output {
  const armor = clamp(Math.round(armorNow), 0, 20);
  const key = (((armor * 8 + Math.min(foes, 5)) * 64 + Math.round(lean * 10)) * 64 + clamp(Math.round(k.power * 2) + 8, 0, 63)) * 64 + clamp(Math.round(k.aim * 2) + 20, 0, 63);
  const slot = (key * 4 + Math.min(3, Math.floor(played * 4))) * 32 + clamp(Math.round(k.cadence), 0, 31);
  const found = k.memo.get(slot);
  if (found) return found;
  const out: Output = {
    focus: 0, spill: 0, ricochets: 0, pierces: 0, block: 0, tear: 0, heal: 0, hurt: 0, power: 0, aim: 0, armor: 0, armorTurn: 0, weld: 0, parts: 0, fire: 0,
    cards: 0, shots: 0, energyLeft: 0, holes: 0, mines: 0, minesAll: 0, cadence: 0, grow: 0,
  };
  // Les cartes à usage unique quittent peu à peu le paquet.
  const size = Math.max(5, k.cards.reduce((n, c) => n + (c.once ? 1 - played : 1), 0));
  const rate = Math.min(1, k.draw / size);
  const items = k.cards.map((c) => {
    const v: Volley = { focus: 0, spill: 0, ricochets: 0, pierces: 0, tear: 0, holes: 0 };
    for (const s of c.d.shells) volley(s, armor, foes, k, v);
    const f = c.d.flows;
    let worth = v.focus + (foes > 1 ? 0.75 : 0) * v.spill + 1.4 * v.holes + 1.8 * v.tear + f.direct + f.directAll * foes + lean * f.block + f.fire * 1.6 + f.fireAll * foes * 1.6;
    for (const [flow, w] of Object.entries(PLAY_WORTH) as [Flow, number][]) worth += w * f[flow];
    for (const h of c.d.hooks) worth += 3 * hookWorth(h);
    worth += (c.d.mods.pen ?? 0) * 6 + (c.d.mods.dmg ?? 0) * 6 + (c.d.mods.energy ?? 0) * 12 + (c.d.mods.overpenPct ?? 0) * 0.4 + (c.d.mods.mineDmg ?? 0) * 6 + (c.d.mods.keepFire ?? 0) * 14 + (c.d.mods.pierceBounces ?? 0) * 30 + (c.d.mods.bounceDmg ?? 0) * 5
      + (c.d.mods.bouncePen ?? 0) * 3 + (c.d.mods.bounces ?? 0) * 4 + (c.d.mods.wear ?? 0) * -6 + (c.d.mods.platingKept ?? 0) * 1.2 + (c.d.mods.tearOnRicochet ?? 0) * 6;
    return { c, v, worth, ratio: worth / (c.cost + 0.35), here: rate * (c.once ? 1 - played : 1) };
  }).sort((a, b) => b.ratio - a.ratio);
  let energy = k.energy;
  let extraDraw = 0;
  for (const it of items) {
    const f = it.c.d.flows;
    if (it.c.cost >= 99) { out.hurt += it.here * f.hurt; continue; }
    if (it.worth <= 0) continue;
    const share = it.c.cost <= 0 ? it.here : Math.min(it.here, energy / it.c.cost);
    if (share <= 0) continue;
    energy += share * (f.energy - it.c.cost);
    extraDraw += share * f.draw;
    out.cards += share;
    if (it.c.type === 'shot') out.shots += share;
    out.focus += share * (it.v.focus + f.direct + f.directAll + 0.6 * f.misc + f.sight * 1.1);
    out.spill += share * (it.v.spill + f.directAll * (foes - 1));
    out.ricochets += share * it.v.ricochets;
    out.pierces += share * it.v.pierces;
    out.holes += share * it.v.holes;
    out.mines += share * f.mine;
    out.minesAll += share * f.mineAll;
    out.cadence += share * f.cadence;
    out.grow += share * f.grow;
    out.focus += share * f.elan * 1.8;
    out.tear += share * (it.v.tear + f.tear + f.tearAll * 1.3);
    out.block += share * (f.block + f.smoke * 5 + f.brace * 3 + f.jam * 3 + f.blind * 3);
    out.heal += share * f.heal;
    out.hurt += share * (f.hurt + f.junk * 1.5);
    out.power += share * f.power;
    out.aim += share * f.aim;
    out.armor += share * f.armor;
    out.armorTurn += share * f.armorTurn;
    out.weld += share * f.weld;
    out.parts += share * f.parts;
    out.fire += share * (f.fire + f.fireAll);
    out.focus += share * (f.crack + f.detrack) * 2;
  }
  // Une carte de plus vaut une carte moyenne si l'énergie suit.
  const more = Math.min(extraDraw, 6) / Math.max(1, k.draw);
  const gain = 1 + more * 0.45;
  for (const f of ['focus', 'spill', 'block', 'ricochets', 'pierces', 'tear'] as const) out[f] *= gain;
  out.energyLeft = Math.max(0, energy);
  if (k.tank === 'casemate') out.focus += out.energyLeft * 1.6;
  k.memo.set(slot, out);
  return out;
}
const HOOK_FREQ: Partial<Record<Trigger, number>> = {
  turnStart: 1, turnEnd: 1, cardPlayed: 3.2, pierce: 1.6, ricochet: 1.4, pierced: 1.2, deflect: 1.2, tear: 1.4, mine: 2.5, platingGained: 1.6, exhausted: 0.4, shuffled: 0.3,
  kill: 0.25, hpLost: 1, crossfire: 0.8, allyDown: 0.02, potionUsed: 0.1,
};
/** Valeur par tour, en dégâts, d'un déclencheur. */
export function hookWorth(h: HookDigest): number {
  if (h.on === 'combatStart' || h.on === 'combatWon') return 0;
  const freq = Math.min(h.cap, (HOOK_FREQ[h.on] ?? 0.5) * (h.of === 'any' ? 1 : h.of === 'system' ? 0.1 : 0.5)) / h.every;
  const f = h.d.flows;
  let worth = f.direct + f.directAll * 1.7 + f.block * 0.9 + f.fire * 1.6 + f.fireAll * 2.6;
  for (const [flow, w] of Object.entries(PLAY_WORTH) as [Flow, number][]) worth += w * f[flow];
  for (const s of h.d.shells) worth += s.hits * s.dmg * 0.6;
  return (worth * freq * h.odds) / (h.once ? 4 : 1);
}

// ─── Menace d'un ennemi ───────────────────────────────────────────────────────────────────────────
interface Shot { dmg: number; pen: number; hits: number }
/** Action moyenne d'une phase : tout est pondéré par la fréquence de chaque action. */
interface Habit {
  shots: Shot[]; direct: number; fire: number; nuisance: number; plating: number; armor: number; armorTurn: number; power: number; aim: number; tear: number;
  heal: number; teamPower: number; teamPlating: number; smoke: number; minion?: { id: string; rate: number };
}
interface Stage { belowPct: number; habit: Habit; armor: number; plating: number; power: number; /** Renfort appelé en entrant dans la phase. */ calls?: string }
interface Profile { stages: Stage[]; deflectPower: number; deflectHurt: number; griefPower: number; griefPlating: number; spikes: number; wear: number; leaves: number }

const MISC_HARM: Partial<Record<StatusId, number>> = { fissure: 2.6, enraye: 2.5, dessoude: 1.5, dechenille: 3, aveugle: 2.5 };
function habitOf(def: EnemyDef, weights: Map<string, number>): Habit {
  const out: Habit = {
    shots: [], direct: 0, fire: 0, nuisance: 0, plating: 0, armor: 0, armorTurn: 0, power: 0, aim: 0, tear: 0, heal: 0, teamPower: 0, teamPlating: 0, smoke: 0,
  };
  const total = [...weights.values()].reduce((a, b) => a + b, 0);
  const t: Typical = { targetPlating: 8, targetArmor: 100, targetMissingHp: 25 };
  for (const move of def.moves) {
    const w0 = (weights.get(move.id) ?? 0) / total;
    if (w0 <= 0) continue;
    const walk = (effects: readonly Effect[], w: number): void => {
      for (const e of effects) {
        switch (e.op) {
          case 'shot': out.shots.push({ dmg: typicalOf(e.dmg, t), pen: typicalOf(e.pen, t) / POINT, hits: w * typicalOf(e.hits ?? 1, t) }); break;
          case 'damage': if (e.to === 'target' || e.to === 'foes') out.direct += w * typicalOf(e.n, t); break;
          case 'plating': if (e.to !== 'allies') out.plating += w * typicalOf(e.n, t); if (e.to === 'team' || e.to === 'allies') out.teamPlating += w * typicalOf(e.n, t); break;
          case 'armor': if (e.dur === 'combat') out.armor += (w * typicalOf(e.n, t)) / POINT; else out.armorTurn += (w * typicalOf(e.n, t)) / POINT; break;
          case 'tear': out.tear += (w * typicalOf(e.n, t)) / POINT; break;
          case 'heal': out.heal += w * typicalOf(e.n, t); break;
          case 'status': {
            const n = typicalOf(e.n, t) * w;
            if (e.id === 'puissance') { if (e.to !== 'allies') out.power += n; if (e.to === 'team' || e.to === 'allies') out.teamPower += n; } else if (e.id === 'visee') out.aim += (n * 0.7) / POINT;
            else if (e.id === 'fumigene') out.smoke += n;
            else if (e.to === 'target' || e.to === 'foes') {
              if (e.id === 'incendie') { const k = typicalOf(e.n, t); out.fire += (w * k * (k + 1)) / 2; } else out.nuisance += n * (MISC_HARM[e.id] ?? 1);
            }
            break;
          }
          case 'addCard': out.nuisance += w * (e.n ?? 1) * 2; break;
          case 'if': walk(e.then, w * 0.4); walk(e.else ?? [], w * 0.6); break;
          case 'repeat': walk(e.do, w * typicalOf(e.n, t)); break;
          case 'summon': out.minion = { id: e.enemy, rate: (out.minion?.rate ?? 0) + w * (e.n ?? 1) }; break;
          default: break;
        }
      }
    };
    walk(move.effects, w0);
  }
  return out;
}
const count = (list: readonly string[]): Map<string, number> => {
  const m = new Map<string, number>();
  for (const x of list) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
const profiles = new Map<EnemyDef, Profile>();
export function profileOf(id: string): Profile {
  const def = enemyDef(id);
  let p = profiles.get(def);
  if (p) return p;
  const weights = (ai: EnemyDef['ai']): Map<string, number> => (ai.kind === 'cycle' ? count(ai.seq.slice(ai.loopFrom ?? 0)) : ai.kind === 'random' ? new Map(ai.moves.map((m) => [m.move, m.w])) : new Map());
  const stages: Stage[] = def.ai.kind === 'phases'
    ? def.ai.phases.map((ph) => {
      const stage: Stage = { belowPct: ph.belowPct, habit: habitOf(def, weights(ph.ai)), armor: 0, plating: 0, power: 0 };
      for (const e of ph.onEnter ?? []) {
        if (e.op === 'armor' && typeof e.n === 'number') stage.armor += e.n / POINT;
        if (e.op === 'summon') stage.calls = e.enemy;
        if (e.op === 'plating' && typeof e.n === 'number') stage.plating += e.n;
        if (e.op === 'status' && e.id === 'puissance' && typeof e.n === 'number') stage.power += e.n;
      }
      return stage;
    })
    : [{ belowPct: 100, habit: habitOf(def, weights(def.ai)), armor: 0, plating: 0, power: 0 }];
  let deflectPower = 0;
  let deflectHurt = 0;
  let griefPower = 0; // quand un de ses voisins est détruit
  let griefPlating = 0;
  for (const h of def.hooks ?? []) {
    if (h.on === 'allyDown') {
      for (const e of h.do) {
        if (e.op === 'status' && e.id === 'puissance' && typeof e.n === 'number') griefPower += e.n;
        if (e.op === 'plating' && typeof e.n === 'number') griefPlating += e.n;
      }
    }
    if (h.on !== 'deflect') continue;
    for (const e of h.do) {
      if (e.op === 'status' && e.id === 'puissance' && typeof e.n === 'number') deflectPower += e.n;
      if (e.op === 'damage' && typeof e.n === 'number') deflectHurt += e.n;
    }
  }
  const leaves = def.ai.kind === 'cycle' && def.moves.some((m) => m.intent === 'escape') ? def.ai.seq.length : Infinity;
  p = { stages, deflectPower, deflectHurt, griefPower, griefPlating, spikes: def.startStatuses?.reactif ?? 0, wear: 1 + (def.mods?.wear ?? 0) / POINT, leaves };
  profiles.set(def, p);
  return p;
}

// ─── Le combat ────────────────────────────────────────────────────────────────────────────────────
export interface Foe {
  id: string; hp: number; maxHp: number; armor: number; plating: number; power: number; aim: number; stage: number;
  /** Multiplicateur des dégâts et PEN ajoutée : coop et difficulté. */
  scale: number; pen: number;
  /** Tours restants d'une altération, à compter du prochain tour des joueurs. */
  crack: number; detrack: number; jam: number; blind: number; fire: number; smoke: number; reactive: number;
  breach: number; mines: number;
}
export interface Side {
  kit: Kit; hp: number; maxHp: number; armor: number;
  /** Report au prochain tour : Renfort gardé, Visée, altérations. */
  plating: number; sight: number; weld: number; spikes: number; fire: number; crack: number; jam: number; blind: number; smoke: number; heal: number; parts: number;
  /** Cartes en plus au prochain tour. */
  cards: number;
  turrets: { kind: TurretKind; level: number }[];
}
export interface Forecast { loss: number; turns: number; left: number }

export function newFoe(id: string, players: number, difficulty: number): Foe {
  const def = enemyDef(id);
  const harder = enemyScaling(difficulty, def.tier);
  const hp = ((def.hp[0] + def.hp[1]) / 2) * byPlayers(COOP.enemyHp, players) * harder.hp;
  return {
    id, hp, maxHp: hp, armor: (def.armor + harder.armor) / POINT, plating: def.startPlating ?? 0, power: def.startStatuses?.puissance ?? 0, aim: 0, stage: 0,
    scale: byPlayers(COOP.enemyDmg, players) * harder.dmg, pen: (harder.pen + (def.mods?.pen ?? 0)) / POINT, breach: 0, mines: 0, crack: 0, detrack: 0, jam: 0, blind: 0, fire: 0, smoke: 0,
    reactive: def.startStatuses?.reactif ?? 0,
  };
}
export const newSide = (kit: Kit, hp: number, maxHp: number): Side => ({
  kit, hp, maxHp, turrets: [], armor: tankDef(kit.tank).armor / POINT + (kit.mods.armor ?? 0), plating: kit.mods.startPlating ?? 0, sight: 0, weld: 0, spikes: 0, fire: 0, crack: 0, jam: 0,
  blind: 0, smoke: 0, heal: 0, parts: 0, cards: 0,
});

/** Espérance de max(0, X − b) pour X de moyenne m et d'écart type s (loi normale). */
export function overflow(m: number, s: number, b: number): number {
  if (s < 0.01) return Math.max(0, m - b);
  const z = (m - b) / s;
  if (z > 4) return m - b;
  if (z < -4) return 0;
  const phi = 0.3989423 * Math.exp(-0.5 * z * z);
  const k = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = phi * k * (0.3193815 + k * (-0.3565638 + k * (1.781478 + k * (-1.821256 + k * 1.330274))));
  const cdf = z > 0 ? 1 - tail : tail;
  return (m - b) * cdf + s * phi;
}

/** Écart type des dégâts d'un tour, en part de leur moyenne : des jets, des pioches et des obus de trop. */
const SPREAD = 0.45;
const cdf = (z: number): number => 1 / (1 + Math.exp(-1.7 * z));

/** Un ennemi dont on ne connaît que la moyenne des dégâts reçus : `hp` peut passer sous zéro, `on` est la probabilité qu'il tienne encore. */
interface Target extends Foe { v: number; on: number }
function wound(f: Target, n: number): void {
  f.hp -= n;
  f.v += (SPREAD * n) ** 2;
}
const standing = (f: Target): number => (f.v <= 0 ? (f.hp > 0 ? 1 : 0) : Math.min(f.on, cdf(f.hp / Math.sqrt(f.v))));

/** Déroule le combat à partir du prochain tour des joueurs. `lean` : poids du Renfort face aux dégâts dans le choix des cartes. */
export function forecast(foes0: readonly Foe[], sides0: readonly Side[], lean: number, first = 1): Forecast {
  const sides = sides0.map((s) => ({ ...s, kit: { ...s.kit }, turrets: s.turrets.map((x) => ({ ...x })) }));
  const players = sides.length;
  const kept = sides.some((s) => (s.kit.mods.keepFire ?? 0) > 0) ? 1 : 0;
  const targets = Math.min(players, byPlayers(COOP.targets, players)) / players;
  let loss = 0;
  let t = 0;
  let turns = 0;
  // Les plus dangereux par PV d'abord : c'est l'ordre qui coûte le moins.
  const menace = (f: Foe): number => {
    const { habit } = profileOf(f.id).stages[f.stage]!;
    let m = habit.direct + habit.teamPower * 6 + 1;
    for (const s of habit.shots) m += s.hits * (s.dmg + f.power) * 0.6;
    return m / (f.hp + f.plating + f.armor * 3);
  };
  const line: Target[] = foes0.filter((f) => f.hp > 0).map((f) => ({ f: { ...f, v: 0, on: 1 }, m: menace(f) })).sort((a, b) => b.m - a.m).map((x) => x.f);
  let born = 0;
  const mineDmg = Math.max(0, ...sides.map((s) => s.kit.mods.mineDmg ?? 0));
  // Rythme des derniers tours, pour prolonger un combat plus long que l'horizon.
  let rateLoss = 0;
  let rateDmg = 0;
  for (; t < TUNING.horizon; t++) {
    const lossBefore = loss;
    let dealt = 0;
    // ── Tour des joueurs
    let present = 0;
    for (const f of line) present += f.on;
    if (present < 0.04) break;
    turns += Math.min(1, present);
    const foes = Math.max(1, Math.round(present));
    const blocks: number[] = [];
    for (const s of sides) {
      const target = line.find((f) => f.on > 0.25 && f.hp > 0) ?? line.find((f) => f.on > 0.04);
      if (!target) { blocks.push(0); continue; }
      const armor = target.detrack > t ? target.armor / 2 : target.armor;
      const played = 1 - Math.pow(1 - Math.min(1, s.kit.draw / Math.max(5, s.kit.cards.length)), t + first - 1);
      const lead = { ...s.kit, power: s.kit.power, aim: s.kit.aim - (s.blind > t ? 2 : 0) - (target.smoke > t ? 2 : 0) };
      const o = outputOf(lead, armor, foes, lean, played);
      let dmg = o.focus;
      let spill = o.spill;
      let block = o.block;
      let tear = o.tear;
      let holes = o.holes;
      let mines = o.mines;
      let minesAll = o.minesAll;
      const extra: HookDigest[] = s.turrets.map((x) => turretHook(x.kind, x.level));
      for (const x of s.turrets) x.level += TURRET[x.kind].grow + o.grow;
      // Pouvoirs et artefacts, selon ce qui se passe vraiment ce tour.
      const ready = 1 - Math.pow(1 - Math.min(1, s.kit.draw / Math.max(5, s.kit.cards.length)), t); // Système déjà tiré et joué
      const own = s.kit.hooks.length;
      const some = own + s.kit.engines.length;
      for (let i = 0; i < some + extra.length; i++) {
        const h = i < own ? s.kit.hooks[i]! : i < some ? s.kit.engines[i - own]! : extra[i - some]!;
        const n = freq(h, o, t + first) * (i < own || i >= some ? 1 : ready);
        if (n <= 0) continue;
        const f = h.d.flows;
        dmg += n * (f.direct + f.directAll);
        spill += n * f.directAll * (foes - 1);
        if (h.d.shells.length) {
          const v: Volley = { focus: 0, spill: 0, ricochets: 0, pierces: 0, tear: 0, holes: 0 };
          for (const sh of h.d.shells) volley(sh, armor, foes, lead, v);
          dmg += n * v.focus; spill += n * v.spill; tear += n * v.tear; holes += n * v.holes;
        }
        mines += n * f.mine; minesAll += n * f.mineAll;
        s.kit.cadence += n * f.cadence;
        target.fire += n * (f.fire + f.fireAll);
        block += n * (f.block + f.smoke * 5 + f.jam * 3 + f.blind * 3);
        tear += n * (f.tear + f.tearAll);
        dmg += n * (f.energy * 5 + f.draw * 2.2 + f.sight * 1.1 + f.parts * 1.2 + (f.crack + f.detrack) * 2 + f.elan * 1.8);
        if (f.fireAll > 0) for (const x of line) if (x !== target) x.fire += n * f.fireAll;
        s.kit.power += n * f.power;
        s.kit.aim += n * f.aim;
        s.armor += n * f.armor;
        s.weld += n * f.weld;
        s.heal += n * f.heal;
        s.fire += n * f.hurt * 0.5;
      }
      // Puissance et PEN gagnées ce tour servent aux suivants.
      s.kit.power += o.power;
      s.kit.aim += o.aim;
      s.kit.cadence += o.cadence;
      s.armor += o.armor;
      s.weld += o.weld;
      if (t === 0) {
        const sure = o.pierces / Math.max(0.01, o.pierces + o.ricochets);
        dmg += (Math.min(LOST * s.sight, 1 - sure) + 0.08 * s.sight) * (foes > 1 && s.kit.tank === 'casemate' ? 18 : 13) + Math.min(10, s.parts) * 1.1;
        block += s.plating;
        const more = 1 + (0.5 * s.cards) / Math.max(4, s.kit.draw);
        dmg *= more; spill *= more; block *= more;
      }
      if (s.jam > t) dmg *= 0.75;
      block += s.weld + o.armorTurn * 1.4;
      target.fire += o.fire;
      target.mines += mines + minesAll;
      if (minesAll > 0) for (const x of line) if (x !== target) x.mines += minesAll;
      const deeper = (SHOT.breachPct + (s.kit.mods.breachPct ?? 0)) / 100;
      dmg *= 1 + deeper * (target.breach + holes * 0.35) * 0.9;
      target.breach += holes * 0.75;
      if (target.crack > t) dmg *= 1.5;
      const still = Math.min(1, present);
      loss += o.hurt * 0.8 * still;
      const healed = Math.min(s.maxHp - s.hp, o.heal + s.heal) * still;
      s.hp += healed;
      loss -= healed * 0.8;
      s.heal = 0;
      blocks.push(block);
      const prof = profileOf(target.id);
      loss += (target.reactive * o.pierces + prof.deflectHurt * o.ricochets) * 0.8 * target.on;
      target.power += prof.deflectPower * Math.min(3, o.ricochets);
      target.armor = Math.max(0, target.armor - tear * (1 + (prof.wear - 1) * 0.6));
      // Dégâts : la cible la plus rentable jusqu'à en être à peu près sûr, puis le surplus sur la suivante.
      // Un premier passage vise juste assez, un second dépense ce qui reste à s'assurer du résultat.
      dealt += dmg;
      let rest = dmg;
      for (const margin of [0.4, 2.2]) {
        for (const f of line) {
          if (f.on < 0.04) continue;
          if (rest <= 0.5) break;
          const soak = Math.min(f.plating, rest);
          f.plating -= soak;
          rest -= soak;
          const sd = Math.sqrt(f.v + (SPREAD * Math.max(0, f.hp)) ** 2);
          const got = Math.min(Math.max(0, f.hp + margin * sd), rest);
          wound(f, got);
          rest -= got;
        }
      }
      for (const f of line) if (spill > 0.5 && f.on > 0.04 && f !== target) { const got = Math.min(Math.max(0, f.hp + 3), spill); wound(f, got); spill -= got; }
      if (foes === 1 && spill > 0) wound(target, spill * 0.3);
    }
    let down = 0;
    for (const f of line) { const now = standing(f); down += f.on - now; f.on = now; }
    if (down > 0) for (const f of line) if (f.on > 0) { const { griefPower, griefPlating } = profileOf(f.id); f.power += griefPower * down; f.plating += griefPlating * down; }
    // ── Tour des ennemis
    let teamPower = 0;
    let teamPlating = 0;
    if (t + first >= OVERDRIVE.fromTurn) for (const f of line) { const k = overdriveStep(t + first); f.power += OVERDRIVE.puissance * k; f.aim += (OVERDRIVE.calibrage * k) / POINT; }
    const called: Target[] = [];
    const hits = sides.map(() => ({ m: 0, v: 0, ric: 0, pierced: 0, tear: 0, pure: 0 }));
    for (const f of line) {
      if (f.on < 0.02) continue;
      const prof = profileOf(f.id);
      if (f.mines > 0) { f.hp -= f.mines * (MINE.dmg + mineDmg); f.mines = 0; f.on = standing(f); }
      if (f.fire > 0) { f.hp -= f.fire; if (!kept) f.fire = Math.max(0, f.fire - 1); f.on = standing(f); }
      while (prof.stages[f.stage + 1] && f.hp * 100 < prof.stages[f.stage + 1]!.belowPct * f.maxHp) {
        const st = prof.stages[++f.stage]!;
        f.armor = Math.max(0, f.armor + st.armor); f.plating += st.plating; f.power += st.power;
        if (st.calls && line.length < 6) called.push({ ...newFoe(st.calls, players, 0), scale: f.scale, v: 0, on: f.on });
      }
      if (t + first > prof.leaves) { f.on = 0; continue; }
      const { habit } = prof.stages[f.stage]!;
      sides.forEach((s, i) => {
        const h = hits[i]!;
        const dull = f.jam > t ? 0.75 : 1;
        const inc = s.smoke > t ? SHOT.smokePen / POINT : 0;
        for (const sh of habit.shots) {
          const p = chance(sh.pen + f.pen + f.aim + habit.aim - (f.blind > t ? 2 : 0) - inc, s.armor);
          const d = (sh.dmg + f.power) * f.scale * dull * (s.crack > t ? 1.5 : 1);
          const n = sh.hits * targets * f.on;
          h.m += n * p * d;
          h.v += n * p * (1 - p * Math.min(1, n)) * d * d;
          h.ric += n * (1 - p);
          h.pierced += n * p;
          if (s.kit.tank === 'rempart') {
            const back = d * Math.max(0, TANK_RULE.rempart.returnDmgPct / 100 + (s.kit.mods.bounceDmgPct ?? 0) / 100) + (s.kit.mods.bounceDmg ?? 0);
            wound(f, sh.hits * targets * (1 - p) * back * chance(sh.pen, f.armor / 2));
          }
          if (s.spikes > 0) wound(f, sh.hits * targets * p * s.spikes);
        }
        h.m += habit.direct * f.scale * targets * f.on;
        h.pure += (habit.fire + habit.nuisance) * targets * f.on;
        h.tear += habit.tear * targets * f.on;
      });
      f.power += habit.power;
      f.armor += habit.armor;
      f.plating = habit.plating + habit.armorTurn * 2 + habit.smoke * 4;
      f.hp = Math.min(f.maxHp, f.hp + habit.heal);
      teamPower += habit.teamPower * f.on;
      teamPlating += habit.teamPlating * f.on;
      if (habit.minion) born += habit.minion.rate * f.on;
    }
    line.push(...called);
    if (teamPower || teamPlating) for (const f of line) { f.power += teamPower * 0.6; f.plating += teamPlating * 0.6; }
    if (born >= 1 && line.length < 6) {
      const from = line.find((f) => f.on > 0.1 && profileOf(f.id).stages[f.stage]!.habit.minion);
      const minion = from && profileOf(from.id).stages[from.stage]!.habit.minion;
      if (from && minion) line.unshift({ ...newFoe(minion.id, players, 0), scale: from.scale, v: 0, on: from.on });
      born -= 1;
    }
    sides.forEach((s, i) => {
      const h = hits[i]!;
      const b = blocks[i]!;
      // Le Renfort se joue surtout les tours où ça tape : une partie des à-coups est effacée.
      const lost = (1 - TUNING.timing) * overflow(h.m, Math.sqrt(h.v) + 0.15 * h.m, b * 0.92) + TUNING.timing * overflow(h.m, 2 + 0.35 * h.m, b * 0.92) + h.pure + s.fire * Math.min(1, present);
      loss += lost;
      s.hp -= lost;
      s.fire = Math.max(0, s.fire - 1);
      s.armor = Math.max(0, s.armor - h.ric * Math.max(0, 1 + (s.kit.mods.wear ?? 0)) - h.tear);
      // Déclencheurs défensifs du tour adverse.
      const ready = 1 - Math.pow(1 - Math.min(1, s.kit.draw / Math.max(5, s.kit.cards.length)), t);
      const own = s.kit.hooks.length;
      for (let k = 0; k < own + s.kit.engines.length; k++) {
        const hk = k < own ? s.kit.hooks[k]! : s.kit.engines[k - own]!;
        const n = (k < own ? 1 : ready) * (hk.on === 'deflect' ? Math.min(hk.cap, h.ric) : hk.on === 'pierced' ? Math.min(hk.cap, h.pierced) : hk.on === 'hpLost' && lost > 1 ? (hk.once ? 0.25 : 1) : 0);
        if (n <= 0) continue;
        const f = hk.d.flows;
        const target = line.find((x) => x.on > 0.1);
        const w = (n * hk.odds) / hk.every;
        let d = w * (f.direct + f.directAll + f.sight * 1.1);
        for (const sh of hk.d.shells) d += w * sh.hits * sh.dmg * 0.75;
        if (target) wound(target, d);
        const saved = Math.min(lost, w * f.block * 0.7);
        loss -= saved;
        s.hp += saved;
      }
    });
    for (const f of line) f.on = standing(f);
    rateLoss = rateLoss * 0.6 + (loss - lossBefore) * 0.4;
    rateDmg = rateDmg * 0.6 + dealt * 0.4;
  }
  let left = 0;
  for (const f of line) left += Math.max(0, f.hp) * f.on;
  // Combat pas fini au bout de l'horizon : la suite coûte au même rythme, de quoi garder une valeur à chaque dégât.
  if (t >= TUNING.horizon && left > 0) loss += 250 * (1 - Math.exp(-((left / Math.max(4, rateDmg)) * Math.max(3, rateLoss)) / 250));
  return { loss: Math.max(0, loss), turns, left };
}

/** Déclenchements d'un hook pendant le tour des joueurs. Les hooks défensifs sont comptés pendant le tour adverse. */
function freq(h: HookDigest, o: Output, turn: number): number {
  let n: number;
  switch (h.on) {
    case 'turnStart': case 'turnEnd': n = 1; break;
    case 'cardPlayed': n = h.of === 'shot' ? o.shots : h.of === 'any' ? o.cards : h.of === 'system' ? 0.1 : Math.max(0, o.cards - o.shots); break;
    case 'pierce': n = o.pierces; break;
    case 'ricochet': n = o.ricochets; break;
    case 'tear': n = o.tear > 0 ? Math.min(o.tear, 2.5) : 0; break;
    case 'mine': n = o.mines + o.minesAll * 1.6; break;
    case 'platingGained': n = Math.max(0, o.cards - o.shots) + 0.3; break;
    case 'exhausted': n = 0.35; break;
    case 'shuffled': n = 0.3; break;
    case 'kill': n = 0.25; break;
    case 'crossfire': n = 0.8; break;
    default: return 0;
  }
  if (h.once) return turn <= 3 ? (h.odds * Math.min(1, n)) / 3 : 0;
  return (Math.min(h.cap, n) * h.odds) / h.every;
}
