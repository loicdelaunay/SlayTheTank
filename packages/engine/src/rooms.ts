/**
 * Gains, effets hors combat et choix dans le deck, puis les salles qui s'en servent : butin, repos, événement.
 * Ces fonctions MODIFIENT l'état reçu (applyAction travaille sur une copie).
 */
import type {
  Action, CardInst, EventDef, GameEvent, PendingChoice, PlayerRun, Reward, RunCond, RunEffect, RunState,
} from './types.ts';
import { EngineError } from './errors.ts';
import { cardDef, EVENTS, isUpgradable, potionDef, relicDef } from './registry.ts';
import { chance, pick, shuffle } from './rng.ts';
import { REST, REWARD } from './run-balance.ts';
import { cardPool, drawRelic, isDrop, rollCard, rollCards, rollPotion, runMod, stream } from './rewards.ts';

/** Contexte d'une action hors combat. */
export interface Ctx { s: RunState; p: PlayerRun; ev: GameEvent[] }

/** Ce qui reste à faire une fois le choix rendu. */
interface RunResume {
  after: RunEffect[];
  /** Choix annulable (rien de coché) : ce qu'il faut remettre en place. */
  undo?: { room: 'rest' } | { room: 'shop'; index: number; paid: number };
}
const unitOf = (p: PlayerRun): string => `p:${p.id}`;
export const newCard = (s: RunState, id: string, up = false): CardInst => ({ uid: `c${s.uid++}`, id, up: up && cardDef(id).up !== undefined });
/** Lecture dans un tableau avec un index venu du réseau. */
export function at<T>(list: readonly T[] | undefined, index: number): T | undefined {
  return list && Number.isInteger(index) && index >= 0 ? list[index] : undefined;
}

// ─── Gains et pertes ──────────────────────────────────────────────────────────────────────────────
export function gainScrap(p: PlayerRun, n: number): void {
  if (n < 0) { p.scrap = Math.max(0, p.scrap + n); return; }
  if (runMod(p, 'noScrap')) return;
  const got = Math.floor((n * Math.max(0, 100 + runMod(p, 'scrapPct'))) / 100);
  p.scrap += got;
  p.stats.scrapEarned += got;
}
export function heal({ p, ev }: Ctx, n: number): void {
  const got = Math.min(Math.max(0, Math.floor(n)), p.maxHp - p.hp);
  if (got <= 0) return;
  p.hp += got;
  ev.push({ e: 'heal', unit: unitOf(p), n: got });
}
/** Hors combat, un tank ne descend jamais sous 1 PV. */
export function hurt({ p, ev }: Ctx, n: number): void {
  const lost = Math.min(Math.max(0, Math.floor(n)), p.hp - 1);
  if (lost <= 0) return;
  p.hp -= lost;
  ev.push({ e: 'damage', unit: unitOf(p), n: lost, absorbed: 0, source: 'self' });
}
export function gainCard({ p, ev }: Ctx, card: CardInst): void {
  p.deck.push(card);
  ev.push({ e: 'cardAdded', player: p.id, card: { ...card }, where: 'deck' });
}
/** Range un ravitaillement ; faux s'il n'y a plus d'emplacement. */
export function gainPotion(p: PlayerRun, id: string): boolean {
  const slot = p.potions.indexOf(null);
  if (slot < 0) return false;
  p.potions[slot] = id;
  return true;
}
/** Salles qui montrent un butin : ce qui n'a pas trouvé de place y attend le joueur. */
const LOOT_ROOMS: readonly RunState['phase'][] = ['reward', 'treasure', 'event', 'shop', 'rest'];
/** Ravitaillement gagné hors butin. Sans emplacement libre, il rejoint le butin de la salle ; ailleurs, il est perdu et on le dit. */
function givePotion(c: Ctx, id: string): void {
  const { s, p, ev } = c;
  if (gainPotion(p, id)) return;
  if (LOOT_ROOMS.includes(s.phase)) (p.rewards ??= []).push({ kind: 'potion', ids: [id] });
  else ev.push({ e: 'potionLost', player: p.id, id });
}
/** En quittant la salle : un ravitaillement resté là faute de place est perdu. */
export function leavePotions({ p, ev }: Ctx): void {
  if (p.potions.includes(null)) return; // il restait de la place : le joueur n'en voulait pas
  for (const r of p.rewards ?? []) if (r.kind === 'potion' && !r.taken && r.ids?.[0]) ev.push({ e: 'potionLost', player: p.id, id: r.ids[0] });
}
export function gainRelic(c: Ctx, id: string): void {
  const def = relicDef(id);
  const shopPct = runMod(c.p, 'shopPct');
  c.p.relics.push({ id });
  c.ev.push({ e: 'relicGained', player: c.p.id, id });
  const slots = def.mods?.potionSlots ?? 0;
  for (let k = 0; k < slots; k++) c.p.potions.push(null);
  // Un rabais acheté au marchand vaut tout de suite pour le reste de l'étalage.
  if (def.mods?.shopPct) {
    const ratio = (100 + runMod(c.p, 'shopPct')) / Math.max(1, 100 + shopPct);
    for (const item of c.p.shop ?? []) if (!item.sold) item.price = Math.max(1, Math.round(item.price * ratio));
  }
  if (def.onPickup) runEffects(c, def.onPickup);
}

// ─── Effets hors combat ───────────────────────────────────────────────────────────────────────────
type DeckAction = Extract<RunEffect, { op: 'deck' }>['action'];
const deckOptions = (p: PlayerRun, action: DeckAction): CardInst[] =>
  action === 'upgrade' ? p.deck.filter(isUpgradable) : [...p.deck];

function deckAct(c: Ctx, action: DeckAction, uid: string): void {
  const { s, p } = c;
  const i = p.deck.findIndex((d) => d.uid === uid);
  const card = p.deck[i];
  if (!card) return;
  if (action === 'upgrade') card.up = true;
  else if (action === 'remove') p.deck.splice(i, 1);
  else if (action === 'duplicate') gainCard(c, { ...card, uid: newCard(s, card.id).uid });
  else {
    // Transformer : une autre carte du même paquet, au hasard, non peinte.
    const def = cardDef(card.id);
    const found = def.pool === 'malus'
      ? rollMalus(c, card.id)
      : rollCard(s, p, { pool: def.pool === 'token' ? p.tank : def.pool, exclude: [card.id], flow: 'misc' });
    p.deck.splice(i, 1);
    if (found) gainCard(c, newCard(s, found));
  }
}
/** Une Panne transformée reste une Panne : les pannes n'ont pas de rareté de butin, d'où ce tirage à part. */
const rollMalus = ({ s, p }: Ctx, except: string): string | undefined =>
  pick(s, stream(s, p, 'misc'), cardPool(s, 'malus').filter((d) => d.id !== except))?.id;

function openPending(c: Ctx, choice: Omit<PendingChoice, 'id' | 'resume'>, resume: RunResume): void {
  c.p.pending = { id: `r${c.s.uid++}`, ...choice, resume };
}
/** Ouvre un choix dans le deck. Renvoie faux si aucune carte ne convient. */
export function askDeck(c: Ctx, action: DeckAction, n: number, resume: RunResume): boolean {
  const options = deckOptions(c.p, action);
  const max = Math.min(n, options.length);
  if (max <= 0) return false;
  openPending(c, { kind: 'deck', action, options: options.map((o) => ({ ...o })), min: resume.undo ? 0 : max, max }, resume);
  return true;
}

/** Applique les effets dans l'ordre. S'arrête sur un choix du joueur ; la suite est gardée dans `pending.resume`. */
export function runEffects(c: Ctx, effects: readonly RunEffect[]): void {
  const { s, p } = c;
  const queue = [...effects];
  for (let fx = queue.shift(); fx; fx = queue.shift()) {
    switch (fx.op) {
      case 'scrap': gainScrap(p, fx.n); break;
      case 'heal': heal(c, (fx.n ?? 0) + (p.maxHp * (fx.pct ?? 0)) / 100); break;
      case 'hurt': hurt(c, (fx.n ?? 0) + (p.maxHp * (fx.pct ?? 0)) / 100); break;
      case 'maxHp':
        p.maxHp = Math.max(1, p.maxHp + fx.n);
        if (fx.n > 0) heal(c, fx.n);
        p.hp = Math.min(p.hp, p.maxHp);
        break;
      case 'relic': {
        const owned = fx.id !== undefined && p.relics.some((r) => r.id === fx.id);
        const id = fx.id !== undefined && !owned ? fx.id : drawRelic(s, p, fx.rarity);
        // Les effets « onPickup » passent avant la suite.
        if (id) {
          gainRelic(c, id);
          if (p.pending) { (p.pending.resume as RunResume).after.push(...queue); return; }
        } else gainScrap(p, REWARD.scrapInsteadOfRelic);
        break;
      }
      case 'loseRelic': loseRelic(c); break;
      case 'potion': {
        const id = fx.id ?? rollPotion(s, p, 'event');
        if (id) givePotion(c, id);
        break;
      }
      case 'gainCard': gainCard(c, newCard(s, fx.id, fx.upgraded)); break;
      case 'cardReward': {
        const rarity = fx.rarity !== undefined && isDrop(fx.rarity) ? fx.rarity : undefined;
        const ids = rollCards(s, p, REWARD.cards, { pool: fx.pool, rarity, pity: rarity === undefined, flow: 'event' });
        if (!ids.length) break;
        openPending(c, { kind: 'cardReward', action: 'take', options: ids.map((id) => newCard(s, id, fx.upgraded)), min: 0, max: 1 }, { after: queue });
        return;
      }
      case 'deck':
        if (fx.random) {
          for (const card of shuffle(s, stream(s, p, 'misc'), deckOptions(p, fx.action)).slice(0, fx.n)) deckAct(c, fx.action, card.uid);
        } else if (askDeck(c, fx.action, fx.n, { after: queue })) return;
        break;
      case 'chance': {
        const hit = chance(s, stream(s, p, 'event'), fx.pct);
        const text = hit ? fx.thenText : fx.elseText;
        if (text && p.event) p.event.outcome = text;
        queue.unshift(...(hit ? fx.then : fx.else ?? []));
        break;
      }
    }
  }
}

const losable = (p: PlayerRun): number[] => p.relics.flatMap((r, i) => (relicDef(r.id).rarity === 'starter' ? [] : [i]));
function loseRelic(c: Ctx): void {
  const { s, p } = c;
  const i = pick(s, stream(s, p, 'misc'), losable(p));
  if (i === undefined) return;
  const [gone] = p.relics.splice(i, 1);
  // Un emplacement gagné avec l'artefact repart avec lui, vide de préférence.
  for (let k = relicDef(gone!.id).mods?.potionSlots ?? 0; k > 0; k--) {
    const empty = p.potions.lastIndexOf(null);
    const [evicted] = p.potions.splice(empty >= 0 ? empty : p.potions.length - 1, 1);
    if (evicted) givePotion(c, evicted);
  }
}

// ─── Réponse à un choix ───────────────────────────────────────────────────────────────────────────
export function choose(c: Ctx, action: Extract<Action, { t: 'choose' }>): void {
  const { p } = c;
  const pending = p.pending;
  if (!pending || pending.id !== action.id) throw new EngineError('bad-choice');
  const uids = Array.isArray(action.uids) ? action.uids : [];
  const valid = new Set(uids).size === uids.length && uids.length >= pending.min && uids.length <= pending.max
    && uids.every((uid) => pending.options.some((o) => o.uid === uid));
  if (!valid) throw new EngineError('bad-choice');
  const resume = pending.resume as RunResume;
  delete p.pending;

  if (uids.length === 0 && resume.undo) {
    if (resume.undo.room === 'rest') delete p.rest?.done;
    else {
      const item = at(p.shop, resume.undo.index);
      if (item) delete item.sold;
      p.scrap += resume.undo.paid;
    }
    return;
  }
  if (pending.kind === 'cardReward') {
    for (const uid of uids) gainCard(c, pending.options.find((o) => o.uid === uid)!);
  } else {
    if (resume.undo?.room === 'shop') p.removals++;
    for (const uid of uids) deckAct(c, pending.action as DeckAction, uid);
  }
  runEffects(c, resume.after);
}

/** Répond au hasard à tous les choix ouverts, en cochant le minimum. */
export function settlePending(c: Ctx): void {
  for (let guard = 0; c.p.pending && guard < 50; guard++) {
    const { id, options, min } = c.p.pending;
    choose(c, { t: 'choose', id, uids: shuffle(c.s, stream(c.s, c.p, 'misc'), options).slice(0, min).map((o) => o.uid) });
  }
}

// ─── Butin et trésor ──────────────────────────────────────────────────────────────────────────────
export function takeReward(c: Ctx, action: Extract<Action, { t: 'takeReward' }>): void {
  const { s, p } = c;
  const reward = at(p.rewards, action.index);
  if (!reward) throw new EngineError('bad-request');
  if (reward.taken) throw new EngineError('already-done');
  if (reward.kind === 'scrap') {
    reward.taken = true;
    gainScrap(p, reward.n ?? 0);
    return;
  }
  const choice = action.pick ?? (reward.ids?.length === 1 ? 0 : -1);
  const id = at(reward.ids, choice);
  if (!id) throw new EngineError('bad-choice');
  if (reward.kind === 'potion' && !gainPotion(p, id)) throw new EngineError('bad-request', 'aucun emplacement libre');
  reward.taken = true;
  if (reward.kind === 'card') gainCard(c, newCard(s, id, reward.upgraded?.[choice]));
  else if (reward.kind === 'relic' || reward.kind === 'bossRelic' || reward.kind === 'gun') gainRelic(c, id);
}
/** Prend ce qui ne demande aucun choix (joueur absent). */
export function takeObvious(c: Ctx): void {
  const rewards: Reward[] = c.p.rewards ?? [];
  rewards.forEach((r, index) => {
    if (r.taken || r.kind === 'card' || r.kind === 'bossRelic' || r.kind === 'gun' || (r.kind === 'potion' && !c.p.potions.includes(null))) return;
    takeReward(c, { t: 'takeReward', index });
    settlePending(c);
  });
}

// ─── Repos ────────────────────────────────────────────────────────────────────────────────────────
type RestOption = Extract<Action, { t: 'rest' }>['option'];
export function restOptions(p: PlayerRun): RestOption[] {
  if (p.rest?.done) return [];
  const out: RestOption[] = [];
  if (!runMod(p, 'noRestHeal')) out.push('repair');
  if (p.deck.some(isUpgradable)) out.push('paint');
  out.push('scavenge');
  return out;
}
export const restHeal = (p: PlayerRun): number => Math.floor((p.maxHp * Math.max(0, REST.healPct + runMod(p, 'restHealPct'))) / 100);

export function rest(c: Ctx, option: RestOption): void {
  const { p } = c;
  if (p.rest?.done) throw new EngineError('already-done');
  if (!restOptions(p).includes(option)) throw new EngineError('bad-request');
  p.rest = { done: option };
  if (option === 'repair') heal(c, restHeal(p));
  else if (option === 'scavenge') gainScrap(p, REST.scavenge);
  else askDeck(c, 'upgrade', 1, { after: [], undo: { room: 'rest' } });
}

// ─── Événements ───────────────────────────────────────────────────────────────────────────────────
export function meets(p: PlayerRun, cond: RunCond | undefined): boolean {
  if (!cond) return true;
  switch (cond.k) {
    case 'scrap': return p.scrap >= cond.gte;
    case 'hp': return p.hp > cond.gt;
    case 'hasRelics': return losable(p).length >= cond.gte; // l'artefact de départ ne se perd ni ne s'échange
    case 'hasPotion': return p.potions.some((id) => id !== null);
    case 'upgradable': return p.deck.some(isUpgradable);
    case 'tank': return p.tank === cond.is;
  }
}
function eventDef(id: string): EventDef {
  const def = EVENTS[id];
  if (!def) throw new Error(`événement inconnu : ${id}`);
  return def;
}
/** Index des options ouvertes au joueur ; vide s'il a déjà choisi. */
export function eventOptions(p: PlayerRun): number[] {
  if (!p.event || p.event.chosen !== undefined) return [];
  return eventDef(p.event.id).options.flatMap((o, i) => (meets(p, o.if) ? [i] : []));
}
export function chooseEvent(c: Ctx, option: number): void {
  const { p } = c;
  if (!p.event) throw new EngineError('bad-phase');
  if (p.event.chosen !== undefined) throw new EngineError('already-done');
  if (!eventOptions(p).includes(option)) throw new EngineError('bad-choice');
  const def = eventDef(p.event.id).options[option]!;
  p.event.chosen = option;
  p.event.outcome = def.result; // remplacé par le texte du tirage s'il y en a un
  runEffects(c, def.effects);
}

/** Vrai si ces effets ne coûtent rien et ne laissent aucune trace fâcheuse, quoi que dise le sort. */
function harmless(effects: readonly RunEffect[]): boolean {
  return effects.every((fx) => {
    switch (fx.op) {
      case 'scrap': case 'maxHp': return fx.n >= 0;
      case 'hurt': case 'loseRelic': return false;
      case 'gainCard': return cardDef(fx.id).pool !== 'malus';
      case 'deck': return fx.action === 'upgrade'; // retirer, copier ou transformer au hasard peut abîmer un paquet
      case 'chance': return harmless(fx.then) && harmless(fx.else ?? []);
      case 'relic': return fx.id === undefined || harmless(relicDef(fx.id).onPickup ?? []);
      case 'heal': case 'potion': case 'cardReward': return true;
    }
  });
}
/** Événement d'un joueur absent : la première option ouverte sans contrepartie, sinon rien du tout. */
export function skipEvent(c: Ctx): void {
  const { event } = c.p;
  const safe = event && eventOptions(c.p).find((i) => harmless(eventDef(event.id).options[i]!.effects));
  if (safe === undefined) return;
  chooseEvent(c, safe);
  settlePending(c);
}

// ─── Ravitaillements hors combat ──────────────────────────────────────────────────────────────────
export function usePotion(c: Ctx, slot: number): void {
  const id = at(c.p.potions, slot);
  if (!id) throw new EngineError('bad-request');
  const effects = potionDef(id).anytime;
  if (!effects) throw new EngineError('bad-phase');
  c.p.potions[slot] = null;
  c.ev.push({ e: 'potionUsed', player: c.p.id, id });
  runEffects(c, effects);
}
export function tossPotion(p: PlayerRun, slot: number): void {
  if (!at(p.potions, slot)) throw new EngineError('bad-request');
  p.potions[slot] = null;
}
