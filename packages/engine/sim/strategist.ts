/**
 * Stratège : tout ce que le tacticien décide hors combat. Un paquet se juge à ce qu'il coûterait en PV dans les combats qui restent
 * (fluid.ts), une carte à ce qu'elle change à ce coût. Il ne lit ni la graine ni les tirages à venir ; le boss de l'acte est public.
 */
import type {
  Action, CardInst, EventDef, MapNode, Mods, PendingChoice, PlayerRun, RelicInst, RunEffect, RunState,
} from '../src/types.ts';
import { reachable } from '../src/map.ts';
import { cardDef, ENCOUNTERS, encounterDef, EVENTS, relicDef } from '../src/registry.ts';
import { eventOptions, restHeal, restOptions } from '../src/rooms.ts';
import { buyRefusal } from '../src/shop.ts';
import { forecast, makeKit, newFoe, newSide } from './fluid.ts';

type Card = Pick<CardInst, 'id' | 'up'>;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const best = <T>(list: readonly T[], score: (x: T) => number): T | undefined => {
  let top: T | undefined;
  let max = -Infinity;
  for (const x of list) { const n = score(x); if (n > max) { max = n; top = x; } }
  return top;
};

// ─── Combats à venir ──────────────────────────────────────────────────────────────────────────────
interface Prospect { enemies: string[]; w: number }
const listOf = (act: number, kind: string): string[] => Object.values(ENCOUNTERS).filter((e) => e.act === act && e.kind === kind).map((e) => e.id);
const every = (list: readonly string[], n: number): string[] => list.filter((_, i) => i % Math.max(1, Math.floor(list.length / n)) === 0).slice(0, n);
/** Échantillon fixe des combats qui restent, pondéré par leur importance. */
function prospects(s: RunState): Prospect[] {
  const out: Prospect[] = [];
  const add = (ids: readonly string[], w: number): void => { for (const id of ids) out.push({ enemies: encounterDef(id).enemies, w: w / ids.length }); };
  const early = s.floor < 9 ? 1 : 0.6;
  add(every(listOf(s.act, 'normal'), 3), 3 * early);
  add(every(listOf(s.act, 'elite'), 2), 1.2 * early);
  if (!(s.floor >= 16)) add([s.map.bossEncounter], 1.8);
  if (s.act < 3) {
    add(every(listOf(s.act + 1, 'normal'), 2), s.floor >= 16 ? 3 : 1.5);
    add(every(listOf(s.act + 1, 'boss'), 1), s.floor >= 16 ? 2 : 1);
  }
  return out;
}

/** PV que coûteraient ces combats, en moyenne ; écrasé vers le haut pour rester comparable quand un combat est perdu d'avance. */
function costOfDeck(s: RunState, p: PlayerRun, cards: readonly Card[], relics: readonly Pick<RelicInst, 'id'>[], fights: readonly Prospect[]): number {
  const kit = makeKit({ tank: p.tank, cards, relics, allies: s.players.length - 1 });
  let sum = 0;
  for (const { enemies, w } of fights) {
    const { loss } = forecast(enemies.map((id) => newFoe(id, 1, s.difficulty)), [newSide(kit, p.maxHp, p.maxHp)], 1);
    sum += w * 140 * (1 - Math.exp(-loss / 140));
  }
  return sum;
}
/** Un paquet et ce qu'il coûte ; mémorise la référence pour comparer plusieurs changements. */
class Appraiser {
  readonly fights: Prospect[];
  readonly base: number;
  readonly s: RunState;
  readonly p: PlayerRun;
  constructor(s: RunState, p: PlayerRun) {
    this.s = s;
    this.p = p;
    this.fights = prospects(s);
    this.base = costOfDeck(s, p, p.deck, p.relics, this.fights);
  }
  /** PV gagnés si le paquet devenait celui-ci. */
  gain(cards: readonly Card[], relics: readonly Pick<RelicInst, 'id'>[] = this.p.relics): number {
    return this.base - costOfDeck(this.s, this.p, cards, relics, this.fights);
  }
  add(card: Card): number { return this.gain([...this.p.deck, card]) + quirk(card.id); }
  remove(uid: string): number { return this.gain(this.p.deck.filter((c) => c.uid !== uid)); }
  paint(uid: string): number { return this.gain(this.p.deck.map((c) => (c.uid === uid ? { id: c.id, up: true } : c))); }
  relic(id: string): number { return this.gain(this.p.deck, [...this.p.relics, { id }]) + pocket(relicDef(id).mods ?? {}, this.s, this.p) + pickup(id); }
}
/** Ce que le modèle ne voit pas : un choix en jeu vaut un peu plus qu'une moyenne. */
const quirk = (id: string): number => ({ rare: 0.8, uncommon: 0.3 } as Record<string, number>)[cardDef(id).rarity] ?? 0;
/** Artefacts qui agissent hors combat, en PV sur le reste de la partie. */
function pocket(m: Mods, s: RunState, p: PlayerRun): number {
  const left = (3 - s.act) * 15 + (15 - Math.min(15, s.floor));
  const share = left / 45;
  return (m.combatHeal ?? 0) * left * 0.45 + ((m.scrapPct ?? 0) / 25) * 6 * share + (m.rewardCards ?? 0) * 7 * share + ((m.restHealPct ?? 0) / 15) * 8 * share
    + (m.potionSlots ?? 0) * 6 + ((-(m.shopPct ?? 0)) / 25) * 8 * share + ((m.upgradedRewardsPct ?? 0) / 30) * 9 * share
    - (m.noRestHeal ? 22 * share + (p.hp < p.maxHp * 0.6 ? 8 : 0) : 0) - (m.noScrap ? 14 * share : 0) + 2;
}
function pickup(id: string): number {
  let sum = 0;
  for (const e of relicDef(id).onPickup ?? []) sum += quickValue(e);
  return sum;
}
/** Valeur en PV d'un gain, sans regarder le paquet. */
function quickValue(e: RunEffect): number {
  switch (e.op) {
    case 'scrap': return e.n * 0.09;
    case 'heal': return (e.n ?? 0) * 0.6 + (e.pct ?? 0) * 0.35;
    case 'hurt': return -(e.n ?? 0) - (e.pct ?? 0) * 0.7;
    case 'maxHp': return e.n * 1.5;
    case 'relic': return { starter: 0, common: 11, uncommon: 14, rare: 17, boss: 22, shop: 10, event: 10, gun: 20 }[e.rarity ?? 'common'];
    case 'loseRelic': return -13;
    case 'potion': return 4;
    case 'gainCard': return cardDef(e.id).type === 'malus' ? { 'malus-rouille': -8, 'malus-surchauffe': -7, 'malus-enrayage': -4, 'malus-bavure': -2 }[e.id] ?? -2 : 2;
    case 'cardReward': return e.rarity === 'rare' ? 9 : 5;
    case 'deck': return { upgrade: 6, remove: 6, transform: 3, duplicate: 3 }[e.action] * e.n * (e.random && e.action === 'upgrade' ? 0.7 : 1);
    case 'chance': return (e.pct * total(e.then) + (100 - e.pct) * total(e.else ?? [])) / 100;
  }
}
const total = (list: readonly RunEffect[]): number => list.reduce((n, e) => n + quickValue(e), 0);

// ─── Butin, boutique, repos, événements ───────────────────────────────────────────────────────────
/** Gain minimal pour alourdir le paquet. */
const BAR = 0.6;
function rewardAction(s: RunState, p: PlayerRun): Action {
  for (const [index, r] of (p.rewards ?? []).entries()) {
    if (r.taken) continue;
    if (r.kind === 'scrap' || r.kind === 'relic') return { t: 'takeReward', index };
    if (r.kind === 'potion') { if (p.potions.includes(null)) return { t: 'takeReward', index }; continue; }
    const ids = r.ids ?? [];
    if (!ids.length) continue;
    const judge = new Appraiser(s, p);
    if (r.kind === 'bossRelic' || r.kind === 'gun') return { t: 'takeReward', index, pick: best(ids.map((_, i) => i), (i) => judge.relic(ids[i]!))! };
    const scores = ids.map((id, i) => judge.add({ id, up: r.upgraded?.[i] ?? false }));
    const pick = best(ids.map((_, i) => i), (i) => scores[i]!)!;
    if (scores[pick]! > BAR) return { t: 'takeReward', index, pick };
  }
  return { t: 'continue' };
}

function shopAction(s: RunState, p: PlayerRun): Action {
  const judge = new Appraiser(s, p);
  const offers = (p.shop ?? []).flatMap((item, index) => {
    if (buyRefusal(p, item)) return [];
    let gain: number;
    if (item.kind === 'remove') gain = Math.max(...p.deck.map((c) => judge.remove(c.uid))) + 1;
    else if (item.kind === 'relic') gain = judge.relic(item.id!) + 3;
    else if (item.kind === 'potion') gain = p.potions.includes(null) ? 4.5 : 0;
    else gain = judge.add({ id: item.id!, up: item.upgraded ?? false });
    return gain > item.price * 0.055 ? [{ index, score: gain / item.price }] : [];
  });
  const top = best(offers, (o) => o.score);
  return top ? { t: 'buy', index: top.index } : { t: 'continue' };
}

/** PV que coûterait un combat de ce genre avec le paquet actuel. */
function expectedLoss(s: RunState, p: PlayerRun, ids: readonly string[]): number {
  const kit = makeKit({ tank: p.tank, cards: p.deck, relics: p.relics, allies: s.players.length - 1 });
  let sum = 0;
  for (const id of ids) sum += Math.min(p.maxHp * 1.2, forecast(encounterDef(id).enemies.map((e) => newFoe(e, 1, s.difficulty)), [newSide(kit, p.maxHp, p.maxHp)], 1).loss);
  return sum / Math.max(1, ids.length);
}

function restAction(s: RunState, p: PlayerRun): Action {
  const open = restOptions(p);
  if (!open.length) return { t: 'continue' };
  const healed = Math.min(restHeal(p), p.maxHp - p.hp);
  const ahead = s.floor >= 15 ? expectedLoss(s, p, [s.map.bossEncounter]) : expectedLoss(s, p, every(listOf(s.act, 'normal'), 3)) * 2;
  // Un PV compte d'autant plus que la suite menace de tout prendre.
  const price = clamp(0.35 + (ahead - p.hp + 25) / 60, 0.3, 1.6);
  const paint = open.includes('paint') ? bestPaint(s, p) : 0;
  if (open.includes('repair') && healed * price > paint + 2) return { t: 'rest', option: 'repair' };
  return { t: 'rest', option: open.includes('paint') ? 'paint' : open.includes('repair') && healed > 4 ? 'repair' : 'scavenge' };
}
function bestPaint(s: RunState, p: PlayerRun): number {
  const judge = new Appraiser(s, p);
  return Math.max(0, ...distinct(p.deck.filter((c) => !c.up && cardDef(c.id).up)).map((c) => judge.paint(c.uid)));
}
const distinct = (list: readonly CardInst[]): CardInst[] => [...new Map(list.map((c) => [`${c.id}${c.up}`, c])).values()];

function eventAction(p: PlayerRun): Action {
  const open = eventOptions(p);
  if (!open.length || !p.event) return { t: 'continue' };
  const def = EVENTS[p.event.id] as EventDef;
  const ratio = p.hp / p.maxHp;
  const price = 0.5 + 1.1 * (1 - ratio);
  const value = (effects: readonly RunEffect[]): number => effects.reduce((sum, e) => {
    if (e.op === 'heal') return sum + Math.min(p.maxHp - p.hp, (e.n ?? 0) + (p.maxHp * (e.pct ?? 0)) / 100) * price;
    if (e.op === 'hurt') { const n = (e.n ?? 0) + (p.maxHp * (e.pct ?? 0)) / 100; return sum - n * price - (n >= p.hp * 0.55 ? 40 : 0); }
    if (e.op === 'potion') return sum + (p.potions.includes(null) ? 4 : 0);
    if (e.op === 'scrap') return sum + Math.max(-p.scrap, e.n) * 0.09;
    if (e.op === 'relic' && e.id) return sum + 9 + quickMods(e.id);
    if (e.op === 'chance') return sum + (e.pct * value(e.then) + (100 - e.pct) * value(e.else ?? [])) / 100;
    return sum + quickValue(e);
  }, 0);
  return { t: 'event', option: best(open, (i) => value(def.options[i]!.effects))! };
}
const quickMods = (id: string): number => ({ 'evt-figurine-chef': 9, 'evt-loupe-felee': -4, 'evt-tube-de-colle': 4, 'evt-notice-manquante': 2 } as Record<string, number>)[id] ?? 0;

/** Choix dans le deck ou carte proposée par un événement. */
function deckAnswer(s: RunState, p: PlayerRun, pending: PendingChoice): Action {
  const judge = new Appraiser(s, p);
  const score = (c: CardInst): number => {
    switch (pending.action) {
      case 'upgrade': return judge.paint(c.uid);
      case 'remove': case 'transform': return judge.remove(c.uid);
      case 'duplicate': return judge.add(c);
      default: return judge.add(c);
    }
  };
  const ranked = pending.options.map((o) => ({ o, n: score(o) })).sort((a, b) => b.n - a.n);
  const least = pending.kind === 'deck' ? Math.max(1, pending.min) : pending.min;
  const uids = ranked.filter((x, i) => i < least || x.n > (pending.kind === 'cardReward' ? BAR : 0)).slice(0, pending.max).map((x) => x.o.uid);
  return { t: 'choose', id: pending.id, uids };
}

// ─── La route ─────────────────────────────────────────────────────────────────────────────────────
function mapAction(s: RunState, p: PlayerRun): Action {
  const normal = expectedLoss(s, p, every(listOf(s.act, s.floor < 3 ? 'weak' : 'normal'), 3)) / p.maxHp;
  const elite = expectedLoss(s, p, listOf(s.act, 'elite')) / p.maxHp;
  const hp0 = s.players.reduce((n, x) => n + x.hp / x.maxHp, 0) / s.players.length;
  const memo = new Map<string, number>();
  /** Valeur, en PV, du meilleur chemin jusqu'au boss. */
  const walk = (node: MapNode, hp: number, scrap: number): number => {
    const key = `${node.id}|${Math.round(hp * 12)}|${Math.min(4, Math.floor(scrap / 60))}`;
    const known = memo.get(key);
    if (known !== undefined) return known;
    let here = 0;
    let after = hp;
    let purse = scrap;
    switch (node.kind) {
      case 'combat': after -= clamp(normal, 0.04, 0.5); purse += 15; here = 7; break;
      case 'elite': after -= clamp(elite, 0.12, 0.9); purse += 30; here = 21; break;
      case 'rest': if (hp < 0.72) after = Math.min(1, hp + 0.3); else here = 7; break;
      case 'shop': here = clamp((scrap - 40) * 0.075, 0, 20); purse = Math.min(scrap, 50); break;
      case 'event': here = 8; break;
      case 'treasure': here = 15; purse += 30; break;
      case 'boss': memo.set(key, hp * p.maxHp * 0.7); return hp * p.maxHp * 0.7;
    }
    // Arriver à sec dans une salle dangereuse, c'est souvent la fin.
    if (after < 0.18) here -= (0.18 - after) * 300;
    after = Math.max(0.05, after);
    const next = reachable(s.map, node.id).map((n) => walk(n, after, purse));
    const value = here + (next.length ? Math.max(...next) : 0);
    memo.set(key, value);
    return value;
  };
  return { t: 'vote', node: best(reachable(s.map, s.nodeId), (n) => walk(n, hp0, p.scrap))!.id };
}

/** Prochaine action hors combat, ou null s'il n'y a rien à faire. */
export function roomMove(s: RunState, p: PlayerRun): Action | null {
  if (p.pending) return deckAnswer(s, p, p.pending);
  if (p.done) return null;
  switch (s.phase) {
    case 'map': return p.vote ? null : mapAction(s, p);
    case 'reward': case 'treasure': return rewardAction(s, p);
    case 'shop': return shopAction(s, p);
    case 'rest': return restAction(s, p);
    case 'event': return eventAction(p);
    default: return null;
  }
}

/** Valeur, en PV sur les combats à venir, d'une carte ajoutée au paquet : pour les outils d'analyse. */
export const appraise = (s: RunState, p: PlayerRun, card: Card): number => new Appraiser(s, p).add(card);
