/**
 * Bot glouton du simulateur. Il note chaque coup par son espérance (previewShot pour les obus), couvre les dégâts
 * annoncés, puis joue le meilleur rapport valeur / énergie. Il ne lit ni la graine ni l'ordre de la pioche.
 * Une « valeur » de 1 correspond à 1 dégât infligé ou à 1 PV sauvé.
 */
import type {
  Action, CardInst, CombatPlayer, Cond, Counter, Effect, EventDef, Hook, MapNode, Mods, NodeKind, PendingChoice, PlayerRun, RelicRarity,
  ApplyResult, RunEffect, RunState, ShotPreview, StatusId, TankId, Unit, Val,
} from '../src/types.ts';
import { combatOf, costOf, livingEnemies, readVal, seatOf, statusOf, test, unitById } from '../src/combat-read.ts';
import type { Reader } from '../src/combat-read.ts';
import { legalCombatActions } from '../src/combat.ts';
import { reachable } from '../src/map.ts';
import { previewIntent, previewShot } from '../src/preview.ts';
import { cardBody, cardDef, EVENTS, potionDef, relicDef } from '../src/registry.ts';
import { applyAction, createRun } from '../src/run.ts';
import { eventOptions, restHeal, restOptions } from '../src/rooms.ts';
import { buyRefusal } from '../src/shop.ts';

type Shot = Extract<Effect, { op: 'shot' }>;

/** Ce qu'il faut savoir pour noter un effet, en combat ou « en moyenne » pour construire le deck. */
interface Env {
  num(v: Val): number;
  odds(c: Cond): number;
  shot(fx: Shot): number;
  /** Dégâts attendus d'ici au prochain tour, Renfort déposé. */
  danger: number;
  /** PV sauvés en moyenne par n points de Renfort de plus (un obus qui ricoche n'entame pas le Renfort). */
  saves(n: number): number;
  /** Prix d'un PV : monte quand la coque est basse. */
  hpPrice: number;
  /** Longueur probable du combat, autour de 1. */
  length: number;
  foes: number;
  allies: number;
  missingHp: number;
  parts: number;
  debuffs: number;
}

// ─── Barèmes ──────────────────────────────────────────────────────────────────────────────────────
/** Valeur d'un point : sur soi pour les bonus, sur un ennemi pour les altérations négatives. */
const STATUS: Record<StatusId, number> = {
  puissance: 6, calibrage: 5, visee: 1.6, reactif: 3, fumigene: 3, reparation: 2.5, vernis: 3.5, soudure: 6, blocage: 2.5,
  fissure: 4, enraye: 3.5, dessoude: 1, incendie: 2, dechenille: 3.5, aveugle: 3,
};
const BUFFS = new Set<StatusId>(['puissance', 'calibrage', 'visee', 'reactif', 'fumigene', 'reparation', 'vernis', 'soudure', 'blocage']);
/** Cumulables pour tout le combat : valent plus dans un combat long. */
const LASTING = new Set<StatusId>(['puissance', 'calibrage', 'soudure', 'reactif']);
const MOD: Partial<Record<keyof Mods, number>> = {
  energy: 14, draw: 9, pen: 5, dmg: 6, flankPen: 2, pierceChance: 0.5, incomingChance: -0.6, bounces: 4, bounceDmgPct: 0.1, bounceDmg: 1.5,
  bouncePen: 1.5, tearOnRicochet: 3, tearOnPierce: 4, wear: -5, armor: 5, platingKept: 0.7, startPlating: 0.5, retainHand: 5, maxHand: 0.5,
};
/** Déclenchements attendus dans un combat moyen. */
const TRIGGERS: Partial<Record<Hook['on'], number>> = {
  combatStart: 1, turnStart: 4, turnEnd: 4, combatWon: 1, cardPlayed: 14, pierce: 7, ricochet: 6, pierced: 4, deflect: 4, kill: 2, tear: 5,
  hpLost: 4, platingGained: 6, exhausted: 2, shuffled: 1, potionUsed: 0.3, crossfire: 2, allyDown: 0.2,
};
/** Compteurs moyens, pour noter une carte hors combat. */
const TYPICAL: Partial<Record<Counter, number>> = {
  hand: 4, draw: 8, discard: 6, exhaust: 2, cardsThisTurn: 2, shotsThisTurn: 2, piercesThisTurn: 1, ricochetsThisTurn: 1, piercesThisCombat: 5,
  ricochetsThisCombat: 5, tornThisTurn: 1, tornThisCombat: 5, armor: 6, plating: 6, parts: 4, energy: 1, hp: 45, missingHp: 25, turn: 3,
  enemies: 2, allies: 1, relics: 6, x: 3, targetArmor: 5, targetPlating: 3, targetMissingHp: 15,
};
const TYPICAL_ARMOR = 5;

const total = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

// ─── Noter des effets ─────────────────────────────────────────────────────────────────────────────
const values = (fx: readonly Effect[] | undefined, env: Env): number => total((fx ?? []).map((e) => valueOf(e, env)));

function hookValue(hook: Hook, env: Env): number {
  const often = (TRIGGERS[hook.on] ?? 1) * env.length;
  let times = hook.onTurn !== undefined ? 1 : often / (hook.every ?? 1);
  if (hook.perTurn) times = Math.min(times, hook.perTurn * 4 * env.length);
  if (hook.perCombat) times = Math.min(times, hook.perCombat);
  return times * (hook.if ? 0.6 : 1) * values(hook.do, { ...env, danger: 8, saves: AVERAGE.saves });
}
const modsValue = (mods: Mods, env: Env): number =>
  total((Object.keys(mods) as (keyof Mods)[]).map((k) => (MOD[k] ?? 0) * (mods[k] ?? 0))) * env.length;

function valueOf(e: Effect, env: Env): number {
  switch (e.op) {
    case 'shot': return env.shot(e);
    case 'damage': return (e.to === 'self' ? -env.hpPrice : 1) * env.num(e.n) * (e.to === 'foes' ? env.foes : 1);
    case 'plating': {
      if (e.to === 'target') return env.num(e.n) * 0.8;
      if (e.to === 'allies') return env.allies * env.num(e.n) * 0.7;
      const n = env.num(e.n);
      const saved = env.saves(n);
      return saved * env.hpPrice + Math.max(0, n - saved) * 0.12 + (e.to === 'team' ? env.allies * n * 0.7 : 0);
    }
    case 'armor': {
      const n = env.num(e.n);
      const mine = e.to === 'self' || e.to === 'team' || e.to === 'allies';
      if (typeof e.n === 'number' && e.n < 0) return mine ? e.n * 4 : -e.n * 2.6 * (e.to === 'foes' ? env.foes : 1);
      return n * (e.dur === 'combat' ? 4.5 * env.length : Math.min(2.5, env.danger * 0.15)) * (e.to === 'allies' ? env.allies : 1);
    }
    case 'tear': return env.num(e.n) * 2.6 * (e.to === 'foes' ? env.foes : 1);
    case 'status': {
      const n = env.num(e.n);
      const amount = e.id === 'incendie' ? (n * (n + 1)) / 4 : LASTING.has(e.id) ? n * env.length : n <= 2 ? n : 2 + (n - 2) * 0.6;
      const worth = amount * STATUS[e.id] * (e.id === 'fumigene' ? clamp(env.danger / 10, 0.3, 1.6) : 1);
      const onSelf = e.to === 'self' || e.to === 'team' || e.to === 'allies';
      if (onSelf) return (BUFFS.has(e.id) ? 1 : -1) * worth * (e.to === 'allies' ? env.allies : 1);
      return (BUFFS.has(e.id) ? 0.8 : 1) * worth * (e.to === 'foes' ? env.foes : 1);
    }
    case 'cleanse': return env.debuffs * 3;
    case 'heal': return Math.min(env.num(e.n), env.missingHp) * env.hpPrice;
    case 'loseHp': return -env.num(e.n) * env.hpPrice;
    case 'draw': return env.num(e.n) * 3.2;
    case 'energy': return env.num(e.n) * 5;
    case 'parts': return env.num(e.n) * 2;
    case 'spendParts': return env.parts >= e.n ? values(e.then, env) - e.n * 1.2 : values(e.else, env);
    case 'spendAllParts': {
      const x = env.parts;
      const num = (v: Val): number => (typeof v === 'number' ? v : v.of === 'x' ? Math.min(v.max ?? Infinity, Math.floor((v.base ?? 0) + v.per * x)) : env.num(v));
      return values(e.then, { ...env, num }) - x * 1.2;
    }
    case 'addCard': {
      const bad = cardDef(e.card).type === 'malus';
      return (e.n ?? 1) * (bad ? -3 : e.where === 'hand' ? 5 : 2);
    }
    case 'handPick': return { exhaust: 1.5, discard: -1, upgrade: 3, retain: 1, toDrawTop: 0.5, copy: 5, free: 5 }[e.action] * e.n;
    case 'pilePick': return 4 * e.n;
    case 'discover': return e.free ? 7 : 5;
    case 'stance': return 1;
    case 'power': return hookValue(e.hook, env);
    case 'mod': return modsValue(e.mods, env);
    case 'if': {
      const p = env.odds(e.c);
      return p * values(e.then, env) + (1 - p) * values(e.else, env);
    }
    case 'repeat': return env.num(e.n) * values(e.do, env);
    case 'summon': case 'escape': return 0;
  }
}

// ─── Noter une carte hors combat ──────────────────────────────────────────────────────────────────
const typical = (v: Val): number =>
  typeof v === 'number' ? v : clamp(Math.floor((v.base ?? 0) + v.per * (TYPICAL[v.of] ?? 1)), 0, v.max ?? Infinity);
const AVERAGE: Env = {
  num: typical,
  odds: () => 0.55,
  shot(fx) {
    const m = fx.mods ?? {};
    const armor = m.flank ? Math.floor(TYPICAL_ARMOR / 2) : TYPICAL_ARMOR;
    const chance = m.force === 'ricochet' ? 0 : m.force === 'pierce' ? 1 : clamp(0.5 + (typical(fx.pen) - armor) / 10, 0, 1);
    const dmg = typical(fx.dmg);
    const bounced = (1 - chance) * (dmg * ((m.bounceDmgPct ?? 50) / 100) + (m.bounceDmg ?? 0)) * 0.6 * (1 + (m.bounces ?? 0) * 0.3);
    const one = chance * (dmg + 2.6 * (m.tearOnPierce ?? 0) + values(fx.onPierce, AVERAGE)) + bounced
      + (1 - chance) * (2 + 2.6 * (m.tearOnRicochet ?? 0) + values(fx.onRicochet, AVERAGE)) + 0.25 * values(fx.onKill, AVERAGE);
    return one * typical(fx.hits ?? 1) * (fx.to === 'foes' ? 1.8 : 1);
  },
  danger: 11, saves: (n) => Math.min(n, 11) * 0.75, hpPrice: 1.1, length: 1.1, foes: 1.8, allies: 0, missingHp: 25, parts: 4, debuffs: 0.6,
};
const worthCache = new Map<string, number>();
/** Valeur d'une carte pour le deck : ce qu'elle apporte au-delà de l'énergie qu'elle coûte. */
export function cardWorth(card: Pick<CardInst, 'id' | 'up'>): number {
  const key = `${card.id}${card.up ? '+' : ''}`;
  let worth = worthCache.get(key);
  if (worth === undefined) {
    const body = cardBody(card);
    const cost = body.cost === 'X' ? 3 : body.cost === 'unplayable' ? 1 : body.cost;
    worth = values(body.effects, AVERAGE) + total((body.inHand ?? []).map((h) => hookValue(h, AVERAGE) * 0.4)) - cost * 8.5
      + (body.innate ? 1 : 0) + (body.retain ? 1 : 0) - (body.ethereal ? 1 : 0) - (cardDef(card.id).type === 'malus' ? 12 : 0);
    worthCache.set(key, worth);
  }
  return worth;
}
const paintGain = (card: CardInst): number => cardWorth({ id: card.id, up: true }) - cardWorth(card) + (cardDef(card.id).rarity === 'starter' ? 0 : 1);
const best = <T>(list: readonly T[], score: (x: T) => number): T | undefined => {
  let top: T | undefined;
  let max = -Infinity;
  for (const x of list) { const n = score(x); if (n > max) { max = n; top = x; } }
  return top;
};

// ─── En combat ────────────────────────────────────────────────────────────────────────────────────
interface Fight { s: RunState; me: CombatPlayer; p: PlayerRun; threat: Map<string, number>; env: Omit<Env, 'num' | 'odds' | 'shot'> }

/** Loi de la somme des dégâts après un obus de plus. */
function addShell(odds: readonly number[], dmg: number, chance: number): number[] {
  const out = Array<number>(odds.length + dmg).fill(0);
  odds.forEach((q, d) => { out[d]! += q * (1 - chance); out[d + dmg]! += q * chance; });
  return out;
}

function readFight(full: RunState, p: PlayerRun): Fight {
  // Les prévisions copient les joueurs : le deck, inutile en combat, est laissé de côté.
  const s: RunState = { ...full, players: full.players.map((x) => ({ ...x, deck: [] })) };
  const c = combatOf(s);
  const me = seatOf(c, p.id)!;
  const threat = new Map<string, number>();
  let odds = [1]; // odds[d] : probabilité que les obus annoncés fassent d dégâts en tout, avant Renfort
  for (const e of livingEnemies(c)) {
    const intent = previewIntent(s, e.id);
    const shots = intent.targets.includes(p.id) ? intent.shots : undefined;
    const chance = (shots?.chance[p.id] ?? 0) / 100;
    threat.set(e.id, shots ? shots.dmg * shots.hits * chance : 0);
    for (let k = 0; shots && chance > 0 && k < shots.hits; k++) odds = addShell(odds, shots.dmg, chance);
  }
  /** PV perdus en moyenne avec ce Renfort ; être détruit coûte bien plus que les PV restants. */
  const lossWith = (plating: number): number =>
    total(odds.map((q, d) => { const hurt = Math.max(0, d - plating); return q * (hurt >= me.unit.hp ? hurt + 30 : hurt); }));
  const danger = lossWith(me.unit.plating);
  const ratio = me.unit.hp / me.unit.maxHp;
  const debuffs = (Object.keys(me.unit.statuses) as StatusId[]).filter((id) => !BUFFS.has(id) && statusOf(me.unit, id) > 0).length;
  return {
    s, me, p, threat,
    env: {
      danger, saves: (n) => danger - lossWith(me.unit.plating + n), hpPrice: 1 + 0.9 * (1 - ratio),
      length: { combat: 0.75, elite: 1.1, boss: 1.5 }[c.kind] * (c.turn > 4 ? 0.7 : 1),
      foes: livingEnemies(c).length, allies: c.players.filter((o) => o.unit.alive && o !== me).length,
      missingHp: me.unit.maxHp - me.unit.hp, parts: me.parts, debuffs,
    },
  };
}

/** Un dégât vaut plus s'il achève, et encore plus si la cible allait faire mal. */
function hitValue(f: Fight, unit: Unit, dmg: number): number {
  const real = Math.min(dmg, unit.hp);
  return real + (dmg >= unit.hp ? 5 + (f.threat.get(unit.id) ?? 0) * f.env.hpPrice : 0) + (real / Math.max(1, unit.hp)) * 2;
}

function previewValue(f: Fight, preview: ShotPreview, fx: Shot, env: Env, scale: number): number {
  let sum = 0;
  let onPierce = 0;
  let onRicochet = 0;
  for (const seg of preview.segments) {
    const unit = unitById(combatOf(f.s), seg.to);
    if (!unit || unit.side !== 'enemy') continue;
    const reach = seg.reach / 100;
    const pierce = seg.chance / 100;
    const sting = statusOf(unit, 'reactif') * f.env.hpPrice; // son blindage réactif nous revient
    sum += reach * (pierce * (hitValue(f, unit, Math.floor(seg.dmg * scale)) - sting) + (1 - pierce) * Math.min(unit.armor, 1 + (fx.mods?.tearOnRicochet ?? 0)) * 2.6);
    onPierce += reach * pierce;
    onRicochet += reach * (1 - pierce);
  }
  return sum + onPierce * values(fx.onPierce, env) + onRicochet * values(fx.onRicochet, env);
}

/** Environnement d'un coup précis : carte ou ravitaillement, cible, énergie dépensée. */
function envFor(f: Fight, what: string | { potion: number }, card: CardInst | undefined, target: string | undefined, x: number): Env {
  const c = combatOf(f.s);
  const reader: Reader = {
    s: f.s, actor: f.me.unit, x, target: target ? unitById(c, target) : undefined, scope: card ? { card, paid: x } : undefined,
  };
  // La prévision suit le premier obus du premier tir ; les tirs suivants de la même carte en sont déduits par proportion.
  let first: { dmg: number } | undefined;
  const env: Env = {
    ...f.env,
    num: (v) => readVal(reader, v),
    odds: (cond) => (cond.k === 'lastShot' ? 0.5 : test(reader, cond) ? 1 : 0),
    shot(fx) {
      const dmg = env.num(fx.dmg);
      first ??= { dmg };
      const scale = first.dmg > 0 ? dmg / first.dmg : 1;
      // Sans cible choisie : tous les ennemis d'un coup (foes), ou la moyenne sur chacun (randomFoe).
      const targets = fx.to === 'randomFoe' ? livingEnemies(c).map((e) => e.id) : [target];
      const each = targets.map((id) => {
        const preview = previewShot(f.s, f.p.id, what, id);
        return preview ? previewValue(f, preview, fx, env, scale) : AVERAGE.shot(fx);
      });
      return (total(each) / Math.max(1, each.length)) * env.num(fx.hits ?? 1);
    },
  };
  return env;
}

function cardScore(f: Fight, card: CardInst, target: string | undefined, cost: number): number {
  const body = cardBody(card);
  return values(body.effects, envFor(f, card.uid, card, target, cost)) + (cardDef(card.id).type === 'malus' && body.exhaust ? 2 : 0);
}

function combatAction(s: RunState, p: PlayerRun): Action {
  const legal = legalCombatActions(s, p.id);
  const ready = legal.find((a) => a.t === 'ready' && a.on);
  if (p.pending) return answer(p.pending, legal);
  const f = readFight(s, p);
  const c = combatOf(s);

  const stance = legal.find((a) => a.t === 'stance' && a.is === (f.env.danger >= 8 ? 'face' : 'mobile'));
  if (stance && !f.me.stanceUsed) return stance;

  // L'énergie restante du Casemate se change en Visée : un coup doit faire mieux.
  const spare = f.me.unit.def === 'casemate' ? 2.4 : 0.3;
  let top: { action: Action; score: number } | undefined;
  const consider = (action: Action, score: number): void => { if (score > 0 && (!top || score > top.score)) top = { action, score }; };
  for (const a of legal) {
    if (a.t === 'play') {
      const card = f.me.hand.find((h) => h.uid === a.card);
      if (!card) continue;
      const price = costOf(card);
      const cost = price === 'X' ? f.me.energy : Number(price);
      const value = cardScore(f, card, a.target, cost);
      if (value > spare * cost) consider(a, value / Math.max(0.6, cost));
    } else if (a.t === 'potion') {
      const id = p.potions[a.slot];
      if (!id) continue;
      const value = values(potionDef(id).effects, envFor(f, { potion: a.slot }, undefined, a.target, 0));
      const urgent = f.env.danger >= f.me.unit.hp * 0.6;
      const keep = urgent ? 2 : c.kind === 'boss' ? 5 : c.kind === 'elite' ? 7 : 25;
      if (value > keep) consider(a, value);
    }
  }
  if (top) return top.action;
  return ready ?? legal[0] ?? { t: 'ready', on: true };
}

// ─── Choix de cartes ──────────────────────────────────────────────────────────────────────────────
/** Actions où l'on se défait d'une carte : la moins bonne d'abord. */
const GIVE_UP = new Set(['exhaust', 'discard', 'remove', 'transform']);

function answer(pending: PendingChoice, legal: readonly Action[] = []): Action {
  const giveUp = GIVE_UP.has(pending.action) && pending.kind !== 'pile';
  const score = (o: CardInst): number =>
    pending.action === 'upgrade' ? paintGain(o) : pending.action === 'free' ? Number(cardBody(o).cost) || 0 : giveUp ? -cardWorth(o) : cardWorth(o);
  const ranked = [...pending.options].sort((a, b) => score(b) - score(a));
  // Dans le deck, on a payé ou gagné le droit de choisir : toujours au moins une carte.
  const floor = pending.kind === 'deck' ? Math.max(1, pending.min) : pending.min;
  const wanted = ranked.filter((o, i) => i < floor || (giveUp ? cardWorth(o) < -4 : score(o) > -3));
  const uids = wanted.slice(0, pending.max).map((o) => o.uid);
  if (uids.length >= pending.min) return { t: 'choose', id: pending.id, uids };
  return legal.find((a) => a.t === 'choose') ?? { t: 'choose', id: pending.id, uids };
}

// ─── Hors combat ──────────────────────────────────────────────────────────────────────────────────
const RELIC_WORTH: Record<RelicRarity, number> = { starter: 0, common: 20, uncommon: 26, rare: 32, boss: 40, shop: 24, event: 20 };
const relicWorth = (id: string): number => {
  const def = relicDef(id);
  const known = modsValue(def.mods ?? {}, AVERAGE) + total((def.hooks ?? []).map((h) => hookValue(h, AVERAGE)));
  return RELIC_WORTH[def.rarity] + clamp(known, -15, 30) * 0.5 - (def.mods?.noRestHeal ? 8 : 0) - (def.mods?.noScrap ? 6 : 0);
};

function runValue(p: PlayerRun, effects: readonly RunEffect[]): number {
  const hpPrice = 0.7 + 1.6 * (1 - p.hp / p.maxHp);
  return total(effects.map((e): number => {
    switch (e.op) {
      case 'scrap': return Math.max(-p.scrap, e.n) * 0.12;
      case 'heal': return Math.min(p.maxHp - p.hp, (e.n ?? 0) + (p.maxHp * (e.pct ?? 0)) / 100) * hpPrice;
      case 'hurt': { const n = (e.n ?? 0) + (p.maxHp * (e.pct ?? 0)) / 100; return -n * hpPrice - (n >= p.hp * 0.7 ? 40 : 0); }
      case 'maxHp': return e.n * 1.4;
      case 'relic': return e.id ? relicWorth(e.id) : RELIC_WORTH[e.rarity ?? 'common'];
      case 'loseRelic': return -22;
      case 'potion': return p.potions.includes(null) ? 6 : 0;
      case 'gainCard': return clamp(cardWorth({ id: e.id, up: e.upgraded ?? false }), -14, 10);
      case 'cardReward': return 6 + (e.rarity === 'rare' ? 6 : 0);
      case 'deck': return { upgrade: 7, remove: 9, transform: 5, duplicate: 4 }[e.action] * e.n * (e.random ? 0.6 : 1);
      case 'chance': return (e.pct * runValue(p, e.then) + (100 - e.pct) * runValue(p, e.else ?? [])) / 100;
    }
  }));
}

/** Ce qu'une salle rapporte à l'équipe dans son état actuel. */
function roomWorth(kind: NodeKind, hp: number, scrap: number): number {
  switch (kind) {
    case 'combat': return hp < 0.35 ? -6 : 5;
    case 'elite': return hp > 0.8 ? 14 : hp > 0.6 ? 4 : -30;
    case 'rest': return 6 + (1 - hp) * 26;
    case 'shop': return scrap > 180 ? 10 : scrap > 90 ? 5 : 0;
    case 'event': return 6;
    case 'treasure': return 20;
    case 'boss': return 0;
  }
}
/** Meilleur chemin jusqu'au boss, en supposant 7 % de coque perdue par combat et 25 % par élite. */
function pathWorth(s: RunState, node: MapNode, hp: number, scrap: number, depth: number): number {
  const here = roomWorth(node.kind, hp, scrap);
  if (depth >= 6 || node.kind === 'boss') return here;
  const after = node.kind === 'rest' && hp < 0.6 ? hp + 0.3 : hp - (node.kind === 'elite' ? 0.25 : node.kind === 'combat' ? 0.07 : 0);
  const purse = node.kind === 'shop' ? Math.min(scrap, 60) : scrap + (node.kind === 'elite' ? 30 : node.kind === 'combat' ? 15 : 0);
  return here + 0.9 * Math.max(0, ...reachable(s.map, node.id).map((n) => pathWorth(s, n, clamp(after, 0.05, 1), purse, depth + 1)));
}

function mapAction(s: RunState, p: PlayerRun): Action {
  const hp = total(s.players.map((x) => x.hp / x.maxHp)) / s.players.length;
  const node = best(reachable(s.map, s.nodeId), (n) => pathWorth(s, n, hp, p.scrap, 0))!;
  return { t: 'vote', node: node.id };
}

/** Une carte entre dans le deck si elle vaut mieux que ce qu'on pioche déjà ; un gros deck est plus exigeant. */
const cardBar = (p: PlayerRun): number => (p.deck.length < 16 ? -1 : p.deck.length < 24 ? 1.5 : 5);

function rewardAction(p: PlayerRun): Action {
  for (const [index, r] of (p.rewards ?? []).entries()) {
    if (r.taken) continue;
    if (r.kind === 'scrap' || r.kind === 'relic') return { t: 'takeReward', index };
    if (r.kind === 'potion' && p.potions.includes(null)) return { t: 'takeReward', index };
    const ids = r.ids ?? [];
    if (r.kind === 'bossRelic' && ids.length) return { t: 'takeReward', index, pick: ids.indexOf(best(ids, relicWorth)!) };
    if (r.kind === 'card' && ids.length) {
      const worth = (i: number): number => cardWorth({ id: ids[i]!, up: r.upgraded?.[i] ?? false });
      const pick = best(ids.map((_, i) => i), worth)!;
      if (worth(pick) > cardBar(p)) return { t: 'takeReward', index, pick };
    }
  }
  return { t: 'continue' };
}

function shopAction(p: PlayerRun): Action {
  const offers = (p.shop ?? []).flatMap((item, index) => {
    if (buyRefusal(p, item)) return [];
    const gain = item.kind === 'remove' ? 14
      : item.kind === 'relic' ? relicWorth(item.id!)
        : item.kind === 'potion' ? 5 : cardWorth({ id: item.id!, up: item.upgraded ?? false }) - cardBar(p) + 2;
    return gain > item.price * 0.08 ? [{ index, score: gain / item.price }] : [];
  });
  const top = best(offers, (o) => o.score);
  return top ? { t: 'buy', index: top.index } : { t: 'continue' };
}

function restAction(s: RunState, p: PlayerRun): Action {
  const options = restOptions(p);
  if (!options.length) return { t: 'continue' };
  const useful = Math.min(restHeal(p), p.maxHp - p.hp) / p.maxHp;
  const beforeBoss = s.floor >= 15;
  if (options.includes('repair') && (useful >= 0.27 || (beforeBoss && useful >= 0.15))) return { t: 'rest', option: 'repair' };
  return { t: 'rest', option: options.includes('paint') ? 'paint' : options.includes('repair') && useful > 0.05 ? 'repair' : 'scavenge' };
}

function eventAction(p: PlayerRun): Action {
  const open = eventOptions(p);
  if (!open.length || !p.event) return { t: 'continue' };
  const def = EVENTS[p.event.id] as EventDef;
  return { t: 'event', option: best(open, (i) => runValue(p, def.options[i]!.effects))! };
}

/** Prochaine action du bot, ou null s'il n'a rien à faire (prêt, ou salle finie). */
export function botAction(s: RunState, playerId: string): Action | null {
  const p = s.players.find((x) => x.id === playerId);
  if (!p) return null;
  if (s.phase === 'combat') {
    const me = seatOf(combatOf(s), playerId);
    if (p.pending) return combatAction(s, p);
    return me?.unit.alive && !me.ready ? combatAction(s, p) : null;
  }
  if (p.pending) return answer(p.pending);
  if (p.done) return null;
  switch (s.phase) {
    case 'map': return p.vote ? null : mapAction(s, p);
    case 'reward': case 'treasure': return rewardAction(p);
    case 'shop': return shopAction(p);
    case 'rest': return restAction(s, p);
    case 'event': return eventAction(p);
    default: return null;
  }
}

// ─── Partie complète ──────────────────────────────────────────────────────────────────────────────
export interface GameOptions {
  seed: string;
  tanks: TankId[];
  difficulty: number;
  /** Appelé après chaque action (tests). */
  onStep?: (r: ApplyResult, by: string, action: Action) => void;
}
export interface GameRecord {
  seed: string;
  won: boolean;
  act: number;
  floor: number;
  totalFloors: number;
  actions: number;
  killedBy?: string;
  fights: { encounter: string; kind: string; turns: number; /** PV perdus en moyenne par joueur, en % du maximum. */ lostPct: number }[];
  offered: string[]; // cartes et artefacts proposés en butin
  taken: string[];
  decks: string[][]; // ids finaux, sans doublon, par joueur
  relics: string[][];
}
const MAX_ACTIONS = 40_000;

export function playGame(o: GameOptions): GameRecord {
  let { state } = createRun({ seed: o.seed, difficulty: o.difficulty, players: o.tanks.map((tank, i) => ({ id: `bot${i + 1}`, name: `Bot ${i + 1}`, tank })) });
  const rec: GameRecord = { seed: o.seed, won: false, act: 1, floor: 0, totalFloors: 0, actions: 0, fights: [], offered: [], taken: [], decks: [], relics: [] };
  let hpBefore: number[] = [];
  let turns = 0;
  while (state.phase !== 'victory' && state.phase !== 'defeat') {
    let moved = false;
    for (const { id } of state.players) {
      const action = botAction(state, id);
      if (!action) continue;
      moved = true;
      const before = state;
      if (action.t === 'takeReward') {
        const r = before.players.find((p) => p.id === id)!.rewards![action.index]!;
        if (r.kind === 'card' || r.kind === 'bossRelic') rec.taken.push(r.ids![action.pick ?? 0]!);
      }
      const result = applyAction(state, id, action);
      state = result.state;
      o.onStep?.(result, id, action);
      if (++rec.actions > MAX_ACTIONS) throw new Error(`partie sans fin : ${o.seed}, acte ${state.act}, salle ${state.floor}, ${state.phase}`);

      if (state.combat) turns = state.combat.turn;
      if (before.phase === 'map' && state.nodeId !== before.nodeId) { hpBefore = before.players.map((p) => p.hp); turns = 1; }
      const fight = (before.combat ?? state.combat)?.encounter;
      if (fight && (before.phase === 'combat' || before.phase === 'map') && state.phase !== 'combat') {
        const kind = before.combat?.kind ?? 'combat';
        const lost = state.players.map((p, i) => ((hpBefore[i] ?? p.hp) - (state.phase === 'defeat' ? 0 : p.hp)) / p.maxHp);
        rec.fights.push({ encounter: fight, kind, turns, lostPct: (100 * total(lost)) / lost.length });
        for (const p of state.players) {
          for (const r of p.rewards ?? []) if (r.kind === 'card' || r.kind === 'bossRelic') rec.offered.push(...(r.ids ?? []));
        }
      }
    }
    if (!moved && state.phase !== 'victory' && state.phase !== 'defeat') throw new Error(`partie bloquée : ${o.seed}, acte ${state.act}, salle ${state.floor}, ${state.phase}`);
  }
  return {
    ...rec,
    won: state.phase === 'victory',
    act: state.act, floor: state.floor, totalFloors: state.totalFloors,
    ...(state.phase === 'defeat' ? { killedBy: state.seenEncounters.at(-1) ?? 'inconnu' } : {}),
    decks: state.players.map((p) => [...new Set(p.deck.map((c) => c.id))]),
    relics: state.players.map((p) => p.relics.map((r) => r.id)),
  };
}
