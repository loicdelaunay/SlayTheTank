/**
 * La partie : création, aiguillage des actions, votes de route, enchaînement des salles et des actes.
 * Les fonctions exportées ne modifient jamais l'état reçu ; une action refusée lève EngineError.
 */
import type { Action, ApplyResult, EncounterDef, GameEvent, MapNode, Phase, PlayerRun, RunState, RunStats, TankId } from './types.ts';
import { applyCombatAction, combatOutcome, forceReadyCombat, removePlayerFromCombat, startCombat } from './combat.ts';
import { actHealPct, MAX_DIFFICULTY, startHpPct, startsRusty } from './difficulty.ts';
import { EngineError } from './errors.ts';
import { generateMap, reachable } from './map.ts';
import { ENCOUNTERS, EVENTS, TANKS, tankDef } from './registry.ts';
import { pick, weighted } from './rng.ts';
import { MAP, START } from './run-balance.ts';
import { buildRelicPool, combatRewards, dropSeat, runMod, treasureRewards } from './rewards.ts';
import {
  choose, chooseEvent, eventOptions, gainRelic, heal, hurt, leavePotions, newCard, rest, settlePending, skipEvent, takeObvious, takeReward, tossPotion,
  usePotion,
} from './rooms.ts';
import type { Ctx } from './rooms.ts';
import { buildShop, buy } from './shop.ts';

const RUST = 'malus-rouille';
const MAX_PLAYERS = 4;
const ROOMS: readonly Phase[] = ['reward', 'shop', 'rest', 'event', 'treasure'];
export const isRoom = (phase: Phase): boolean => ROOMS.includes(phase);

const emptyStats = (): RunStats => ({
  dmgDealt: 0, dmgTaken: 0, pierces: 0, ricochets: 0, bestHit: 0, kills: 0, elites: 0, bosses: 0, torn: 0, crossfires: 0, cardsPlayed: 0, scrapEarned: 0,
});

// ─── Création ─────────────────────────────────────────────────────────────────────────────────────
export interface CreateRunOptions { seed: string; difficulty: number; players: { id: string; name: string; tank: TankId; locked?: readonly string[] }[] }

export function createRun(o: CreateRunOptions): ApplyResult {
  const ids = new Set(o.players.map((p) => p.id));
  const valid = o.players.length >= 1 && o.players.length <= MAX_PLAYERS && ids.size === o.players.length
    && o.players.every((p) => p.id !== '' && Object.hasOwn(TANKS, p.tank))
    && Number.isInteger(o.difficulty) && o.difficulty >= 0 && o.difficulty <= MAX_DIFFICULTY;
  if (!valid) throw new EngineError('bad-request');

  const ev: GameEvent[] = [{ e: 'runStart' }];
  const s: RunState = {
    v: 1, seed: o.seed, rng: {}, difficulty: o.difficulty, act: 1, floor: 0, totalFloors: 0,
    map: { act: 1, nodes: [], bossEncounter: '' }, nodeId: null, visited: [], phase: 'map',
    players: [], seenEncounters: [], seenEvents: [], relicPool: [], uid: 1,
  };
  for (const { id, name, tank, locked } of o.players) {
    const def = tankDef(tank);
    s.players.push({
      id, name, tank, hp: Math.ceil((def.maxHp * startHpPct(o.difficulty)) / 100), maxHp: def.maxHp, scrap: START.scrap,
      deck: [...def.deck, ...(startsRusty(o.difficulty) ? [RUST] : [])].map((card) => newCard(s, card)),
      relics: [], potions: Array.from({ length: START.potionSlots + (def.mods.potionSlots ?? 0) }, () => null),
      done: false, removals: 0, ...(locked?.length ? { locked: [...locked] } : {}), stats: emptyStats(),
    });
  }
  // La réserve dépend du nombre de joueurs : une fois l'équipe complète.
  for (const p of s.players) s.relicPool.push(buildRelicPool(s, p));
  for (const p of s.players) gainRelic({ s, p, ev }, tankDef(p.tank).relic);
  openAct(s, 1, ev);
  return { state: s, events: ev };
}

function openAct(s: RunState, act: RunState['act'], ev: GameEvent[]): void {
  const boss = pick(s, 'map', Object.values(ENCOUNTERS).filter((e) => e.act === act && e.kind === 'boss'));
  if (!boss) throw new Error(`aucun boss pour l'acte ${act}`);
  s.act = act;
  s.floor = 0;
  s.nodeId = null;
  s.phase = 'map';
  s.map = generateMap(s, act, s.difficulty, boss.id);
  ev.push({ e: 'actStart', act });
}

// ─── API : chaque fonction travaille sur une copie ────────────────────────────────────────────────
function edit(state: RunState, playerId: string, work: (c: Ctx) => void): ApplyResult {
  // La carte ne change jamais au cours d'un acte : elle est partagée plutôt que copiée à chaque action.
  const { map, ...rest } = state;
  const s: RunState = { ...structuredClone(rest), map };
  const p = s.players.find((x) => x.id === playerId);
  if (!p) throw new EngineError('unknown-player');
  const ev: GameEvent[] = [];
  work({ s, p, ev });
  return { state: s, events: ev };
}

export function applyAction(state: RunState, playerId: string, action: Action): ApplyResult {
  return edit(state, playerId, (c) => {
    dispatch(c, action);
    advance(c.s, c.ev);
  });
}

/** Après un vote : le joueur absent ne bloque plus personne. */
export function forceReady(state: RunState, playerId: string): ApplyResult {
  return edit(state, playerId, (c) => {
    const { s, p } = c;
    if (s.phase === 'combat') forceReadyCombat(s, playerId, c.ev);
    else {
      settlePending(c);
      if (s.phase === 'map') p.vote ??= favourite(s)?.id;
      else if (isRoom(s.phase) && !p.done) skipRoom(c);
    }
    advance(s, c.ev);
  });
}

/** Abandon : le tank quitte la partie. Le dernier joueur reste inscrit dans l'état, et la partie est perdue. */
export function removePlayer(state: RunState, playerId: string): ApplyResult {
  return edit(state, playerId, ({ s, p, ev }) => {
    if (s.phase === 'victory' || s.phase === 'defeat') return;
    if (s.players.length === 1) { endRun(s, false, ev); return; }
    if (s.phase === 'combat') removePlayerFromCombat(s, playerId, ev);
    const seat = s.players.indexOf(p);
    s.players.splice(seat, 1);
    dropSeat(s, seat);
    advance(s, ev);
  });
}

// ─── Aiguillage ───────────────────────────────────────────────────────────────────────────────────
const need = (ok: boolean): void => { if (!ok) throw new EngineError('bad-phase'); };

function dispatch(c: Ctx, action: Action): void {
  const { s, p } = c;
  if (s.phase === 'combat') {
    need(['play', 'potion', 'tossPotion', 'stance', 'ready', 'choose'].includes(action.t));
    applyCombatAction(s, p.id, action, c.ev);
    return;
  }
  need(s.phase === 'map' || isRoom(s.phase));
  if (p.pending && action.t !== 'choose' && action.t !== 'tossPotion') throw new EngineError('pending-choice');
  // Une fois « Continuer » cliqué, la salle est finie pour ce joueur ; seuls ses ravitaillements restent accessibles.
  if (p.done && !['potion', 'tossPotion', 'choose'].includes(action.t)) throw new EngineError('already-done');
  switch (action.t) {
    case 'vote':
      need(s.phase === 'map');
      if (!reachable(s.map, s.nodeId).some((n) => n.id === action.node)) throw new EngineError('bad-node');
      p.vote = action.node;
      break;
    case 'potion': usePotion(c, action.slot); break;
    case 'tossPotion': tossPotion(p, action.slot); break;
    case 'choose': choose(c, action); break;
    case 'takeReward': need(p.rewards !== undefined); takeReward(c, action); break;
    case 'buy': need(s.phase === 'shop'); buy(c, action.index); break;
    case 'rest': need(s.phase === 'rest'); rest(c, action.option); break;
    case 'event': need(s.phase === 'event'); chooseEvent(c, action.option); break;
    case 'continue':
      need(isRoom(s.phase));
      if (eventOptions(p).length > 0) throw new EngineError('pending-choice', 'choisir une option');
      p.done = true;
      break;
    default: throw new EngineError('bad-phase');
  }
}

/** Passe la salle sans rien coûter à l'absent : butin sans choix ramassé, option sans contrepartie d'un événement. */
function skipRoom(c: Ctx): void {
  takeObvious(c);
  skipEvent(c);
  c.p.done = true;
}

// ─── Enchaînement ─────────────────────────────────────────────────────────────────────────────────
/** Fait avancer la partie tant que plus rien n'est attendu des joueurs. */
function advance(s: RunState, ev: GameEvent[]): void {
  if (s.phase === 'combat') {
    const outcome = combatOutcome(s);
    if (outcome === 'won') winCombat(s, ev);
    else if (outcome === 'lost') endRun(s, false, ev);
  } else if (s.phase === 'map') {
    if (!s.players.every((p) => p.vote && !p.pending)) return;
    enterNode(s, favourite(s)!, ev);
    if (s.phase as Phase === 'combat') advance(s, ev); // un artefact peut finir le combat dès l'ouverture
  } else if (isRoom(s.phase) && s.players.every((p) => p.done && !p.pending)) leaveRoom(s, ev);
}

/** Salle la plus votée ; égalité ou aucun vote : tirage. */
function favourite(s: RunState): MapNode | undefined {
  const options = reachable(s.map, s.nodeId);
  const votes = (n: MapNode): number => s.players.filter((p) => p.vote === n.id).length;
  const top = Math.max(...options.map(votes));
  const tied = options.filter((n) => votes(n) === top);
  return tied.length === 1 ? tied[0] : pick(s, 'misc', tied);
}

function enterNode(s: RunState, node: MapNode, ev: GameEvent[]): void {
  // Compté avant d'ajouter la salle : nombre de combats normaux déjà faits dans l'acte.
  const fought = s.map.nodes.filter((n) => n.kind === 'combat' && s.visited.includes(n.id)).length;
  s.nodeId = node.id;
  s.visited.push(node.id);
  s.floor = node.floor;
  s.totalFloors++;
  for (const p of s.players) { delete p.vote; p.done = false; }
  ev.push({ e: 'enterNode', node: node.id, kind: node.kind });
  switch (node.kind) {
    case 'combat': openCombat(s, pickEncounter(s, fought < MAP.weakCombats ? 'weak' : 'normal'), 'combat', ev); break;
    case 'elite': openCombat(s, pickEncounter(s, 'elite'), 'elite', ev); break;
    case 'boss': openCombat(s, s.map.bossEncounter, 'boss', ev); break;
    case 'treasure':
      s.phase = 'treasure';
      for (const p of s.players) p.rewards = treasureRewards(s, p);
      break;
    case 'shop':
      s.phase = 'shop';
      for (const p of s.players) p.shop = buildShop(s, p);
      break;
    case 'rest':
      s.phase = 'rest';
      for (const p of s.players) p.rest = {};
      break;
    case 'event': {
      s.phase = 'event';
      const id = pickEvent(s);
      for (const p of s.players) p.event = { id };
      break;
    }
  }
}

function openCombat(s: RunState, encounter: string, kind: 'combat' | 'elite' | 'boss', ev: GameEvent[]): void {
  s.seenEncounters.push(encounter);
  startCombat(s, encounter, kind, ev);
}

/** Jamais deux fois la même à la suite ; de préférence une rencontre pas encore vue. */
function pickEncounter(s: RunState, kind: EncounterDef['kind']): string {
  const all = Object.values(ENCOUNTERS).filter((e) => e.act === s.act && e.kind === kind);
  const unseen = all.filter((e) => !s.seenEncounters.includes(e.id));
  const last = s.seenEncounters.at(-1);
  const others = all.filter((e) => e.id !== last);
  const pool = unseen.length ? unseen : others.length ? others : all;
  const found = weighted(s, 'misc', pool, (e) => e.w ?? 1);
  if (!found) throw new Error(`aucune rencontre ${kind} pour l'acte ${s.act}`);
  return found.id;
}

function pickEvent(s: RunState): string {
  const all = Object.values(EVENTS).filter((e) => e.acts.includes(s.act));
  const unseen = all.filter((e) => !s.seenEvents.includes(e.id));
  const last = s.seenEvents.at(-1);
  const others = all.filter((e) => e.id !== last);
  const found = pick(s, 'event', unseen.length ? unseen : others.length ? others : all);
  if (!found) throw new Error(`aucun événement pour l'acte ${s.act}`);
  s.seenEvents.push(found.id);
  return found.id;
}

function winCombat(s: RunState, ev: GameEvent[]): void {
  const { kind, players: tanks } = s.combat!;
  for (const p of s.players) {
    const unit = tanks.find((t) => t.playerId === p.id)?.unit;
    if (unit) p.hp = Math.max(1, Math.min(p.maxHp, unit.alive ? unit.hp : 1)); // détruit : retour à 1 PV
    delete p.pending;
    p.done = false;
    if (kind === 'elite') p.stats.elites++;
    if (kind === 'boss') p.stats.bosses++;
    const after = runMod(p, 'combatHeal');
    if (after >= 0) heal({ s, p, ev }, after);
    else hurt({ s, p, ev }, -after);
  }
  delete s.combat;
  if (kind === 'boss' && s.act === 3) { endRun(s, true, ev); return; }
  s.phase = 'reward';
  for (const p of s.players) p.rewards = combatRewards(s, p, kind);
}

function leaveRoom(s: RunState, ev: GameEvent[]): void {
  const boss = s.map.nodes.find((n) => n.id === s.nodeId)?.kind === 'boss';
  for (const p of s.players) {
    leavePotions({ s, p, ev });
    delete p.rewards;
    delete p.shop;
    delete p.event;
    delete p.rest;
    p.done = false;
  }
  s.phase = 'map';
  if (!boss) return;
  for (const p of s.players) heal({ s, p, ev }, Math.ceil(((p.maxHp - p.hp) * actHealPct(s.difficulty)) / 100));
  openAct(s, s.act === 1 ? 2 : 3, ev);
}

/** Fin de partie. Après une défaite, `combat` reste dans l'état : on y lit la rencontre fatale. */
function endRun(s: RunState, won: boolean, ev: GameEvent[]): void {
  s.phase = won ? 'victory' : 'defeat';
  for (const p of s.players) { delete p.pending; delete p.vote; }
  ev.push({ e: 'runEnd', won });
}

