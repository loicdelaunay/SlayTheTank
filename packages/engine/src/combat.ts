/**
 * Combat : point d'entrée pour la partie (run.ts). Ces fonctions MODIFIENT le state reçu et poussent des
 * GameEvent complets et ordonnés. Une action refusée lève EngineError ; la copie préalable est faite par applyAction.
 *
 * Partage avec la partie : le combat tient à jour PlayerRun.hp, les ravitaillements et les statistiques (sauf `elites`,
 * `bosses` et `scrapEarned`), et émet combatStart, combatEnd. La partie applique `combatHeal`, remet à 1 PV les tanks
 * détruits, distribue le butin et retire state.combat.
 *
 * Conventions de l'état : EnemyUnit.targets et touchedBy, CombatPlayer.playerId : ids de JOUEURS (« abc »). Ctx, Action.target
 * et CombatPlayer.crossfired : ids d'UNITÉS (« p:abc », « e:1 »). Le dessus de la pioche est la FIN du tableau `draw`.
 */
import type { Action, CardBody, CardInst, CombatPlayer, CombatState, GameEvent, PlayerRun, RunState, Unit } from './types.ts';
import type { Exec, Frame, Suspended } from './combat-types.ts';
import { announceAll, lockTargets } from './ai.ts';
import { byPlayers, COOP, PLAYER } from './balance.ts';
import { alliesOf, combatOf, costOf, livingEnemies, livingPlayers, readCounter, seatOf } from './combat-read.ts';
import { setUp } from './combat-setup.ts';
import { endTurnFrames, openTurn, triggerFrame } from './combat-turn.ts';
import { newCtx, newExec, resumeExec, run, runApart, tally } from './effects.ts';
import { EngineError } from './errors.ts';
import { hookKeys } from './hooks.ts';
import { cardBody, cardDef, encounterDef, potionDef } from './registry.ts';
import { shuffle } from './rng.ts';
import { enterStance, isTank } from './tanks-rules.ts';

export type CombatOutcome = 'won' | 'lost' | null;

/** Installe state.combat (et state.phase = 'combat'), tire les ennemis et ouvre le premier tour. */
export function startCombat(state: RunState, encounterId: string, kind: CombatState['kind'], events: GameEvent[]): void {
  const c = setUp(state, encounterId, kind, encounterDef(encounterId).enemies);
  announceAll(state);
  events.push({ e: 'combatStart', encounter: encounterId }, { e: 'turnStart', turn: 1, side: 'players' });
  const x = newExec(state, events, null, livingEnemies(c).map((e) => triggerFrame('combatStart', e)));
  run(x);
  openTurn(x, ['combatStart', 'turnStart']);
  settle(state, events);
}

/** Actions de combat : play, potion, tossPotion, stance, ready, choose. */
export function applyCombatAction(state: RunState, playerId: string, action: Action, events: GameEvent[]): void {
  const player = state.players.find((p) => p.id === playerId);
  const seat = state.combat && seatOf(state.combat, playerId);
  if (!player || !seat) throw new EngineError('unknown-player');
  if (combatOutcome(state)) throw new EngineError('bad-phase');
  if (action.t === 'tossPotion') {
    if (!player.potions[action.slot]) throw new EngineError('bad-request');
    player.potions[action.slot] = null;
    return;
  }
  if (!seat.unit.alive) throw new EngineError('dead');
  if (action.t === 'choose') {
    choose(state, player, action, events);
    settle(state, events);
    return;
  }
  if (player.pending) throw new EngineError('pending-choice');
  if (combatOf(state).side !== 'players' || turnIsEnding(state)) throw new EngineError('not-your-turn');
  if (action.t === 'ready') {
    if (seat.ready === action.on) throw new EngineError('already-done');
    setReady(seat, action.on, events);
    settle(state, events);
    return;
  }
  if (seat.ready) throw new EngineError('not-your-turn', 'annuler « Prêt » d’abord');
  switch (action.t) {
    case 'play': play(state, seat, player, action, events); break;
    case 'potion': drink(state, seat, player, action, events); break;
    case 'stance':
      if (!isTank(seat.unit, 'rempart') || (action.is !== 'face' && action.is !== 'mobile')) throw new EngineError('bad-request');
      if (seat.stanceUsed || seat.stance === action.is) throw new EngineError('already-done');
      seat.stanceUsed = true;
      enterStance(events, seat, action.is);
      break;
    default: throw new EngineError('bad-phase');
  }
  settle(state, events);
}

/** Après vote : résout au hasard les choix en attente du joueur, puis le met « prêt » si le tour est encore en cours. */
export function forceReadyCombat(state: RunState, playerId: string, events: GameEvent[]): void {
  const player = state.players.find((p) => p.id === playerId);
  const seat = state.combat && seatOf(state.combat, playerId);
  if (!player || !seat) throw new EngineError('unknown-player');
  const { turn } = combatOf(state);
  while (player.pending && !combatOutcome(state) && combatOf(state).turn === turn) {
    const { id, options, min } = player.pending;
    choose(state, player, { t: 'choose', id, uids: shuffle(state, 'misc', options).slice(0, min).map((o) => o.uid) }, events);
    settle(state, events);
  }
  const c = combatOf(state);
  if (combatOutcome(state) || c.turn !== turn || c.side !== 'players' || turnIsEnding(state) || !seat.unit.alive || seat.ready) return;
  setReady(seat, true, events);
  settle(state, events);
}

/** Retire le tank d'un joueur du combat en cours. À appeler AVANT de l'enlever de state.players. */
export function removePlayerFromCombat(state: RunState, playerId: string, events: GameEvent[]): void {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) throw new EngineError('unknown-player');
  if (!state.combat || !seatOf(state.combat, playerId)) return;
  const c = combatOf(state);
  const over = combatOutcome(state) !== null;
  const saved = player.pending?.resume as Suspended | undefined;
  delete player.pending;
  const before = c.players.length;
  c.players = c.players.filter((p) => p.playerId !== playerId);
  if (over) return;
  // Leurs PV suivent la taille de l'équipe, comme leurs dégâts ; la part déjà perdue reste perdue.
  const ratio = byPlayers(COOP.enemyHp, c.players.length) / byPlayers(COOP.enemyHp, before);
  for (const e of livingEnemies(c)) {
    e.maxHp = Math.max(1, Math.round(e.maxHp * ratio));
    e.hp = Math.min(e.maxHp, Math.max(1, Math.round(e.hp * ratio)));
  }
  for (const e of livingEnemies(c)) if (e.targets.includes(playerId)) lockTargets(state, e);
  // Son choix retenait la fin du tour de toute l'équipe : elle reprend sans lui.
  if (saved && saved.owner === null) run(resumeExec(state, events, saved));
  settle(state, events);
}

/** 'won' : plus d'ennemi ; 'lost' : plus de joueur ; null : le combat continue. L'événement combatEnd est déjà émis. */
export function combatOutcome(state: RunState): CombatOutcome {
  if (!state.combat) return null;
  if (livingPlayers(state.combat).length === 0) return 'lost';
  return livingEnemies(state.combat).length === 0 ? 'won' : null;
}

/** Toutes les actions acceptées pour ce joueur dans le combat en cours (choix multiples : combinaisons voisines seulement). */
export function legalCombatActions(state: RunState, playerId: string): Action[] {
  const player = state.players.find((p) => p.id === playerId);
  const seat = state.combat && seatOf(state.combat, playerId);
  if (!player || !seat || combatOutcome(state)) return [];
  const toss: Action[] = player.potions.flatMap((id, slot) => (id ? [{ t: 'tossPotion' as const, slot }] : []));
  if (!seat.unit.alive) return toss;
  if (player.pending) {
    const { id, options, min } = player.pending;
    const uids = options.map((o) => o.uid);
    const picks = uids.length <= min ? [uids] : uids.map((_, i) => Array.from({ length: min }, (_v, k) => uids[(i + k) % uids.length]!));
    return [...picks.map((picked): Action => ({ t: 'choose', id, uids: picked })), ...toss];
  }
  if (combatOf(state).side !== 'players' || turnIsEnding(state)) return toss;
  if (seat.ready) return [{ t: 'ready', on: false }, ...toss];
  const out: Action[] = [];
  const aimed = (target: CardBody['target'], make: (target?: string) => Action): void => {
    if (target === 'none') out.push(make());
    else for (const u of legalTargets(state, seat, target)) out.push(make(u.id));
  };
  for (const card of seat.hand) {
    if (refusal(state, seat, card)) continue;
    aimed(cardBody(card).target, (target) => ({ t: 'play', card: card.uid, ...(target ? { target } : {}) }));
  }
  player.potions.forEach((id, slot) => { if (id) aimed(potionDef(id).target, (target) => ({ t: 'potion', slot, ...(target ? { target } : {}) })); });
  if (isTank(seat.unit, 'rempart') && !seat.stanceUsed) out.push({ t: 'stance', is: seat.stance === 'face' ? 'mobile' : 'face' });
  out.push({ t: 'ready', on: true }, ...toss);
  return out;
}

// ─── Actions ──────────────────────────────────────────────────────────────────────────────────────
/** Raison pour laquelle une carte de la main ne peut pas être jouée, ou null. */
function refusal(state: RunState, seat: CombatPlayer, card: CardInst): 'unplayable' | 'no-energy' | null {
  const cost = costOf(card);
  if (cost === 'unplayable' || readCounter({ s: state, actor: seat.unit, x: 0 }, 'cardsThisTurn') >= PLAYER.cardsPerTurn) return 'unplayable';
  return typeof cost === 'number' && cost > seat.energy ? 'no-energy' : null;
}
/** Cibles permises. Une carte d'allié vise un autre joueur ; soi-même seulement si personne d'autre n'est en vie. */
export function legalTargets(state: Pick<RunState, 'combat' | 'players' | 'difficulty'>, seat: CombatPlayer, target: CardBody['target']): Unit[] {
  const c = combatOf(state);
  if (target === 'enemy') return livingEnemies(c);
  if (target === 'none') return [];
  const others = alliesOf(c, seat.unit);
  return others.length > 0 ? others : [seat.unit];
}
/** Vérifie la cible demandée ; absente, elle est déduite s'il n'y en a qu'une possible. */
function aimAt(state: RunState, seat: CombatPlayer, target: CardBody['target'], wanted: string | undefined): string[] {
  if (target === 'none') return [];
  const legal = legalTargets(state, seat, target);
  const found = wanted === undefined ? (legal.length === 1 ? legal[0] : undefined) : legal.find((u) => u.id === wanted);
  if (!found) throw new EngineError('bad-target');
  return [found.id];
}

function play(state: RunState, seat: CombatPlayer, player: PlayerRun, action: Extract<Action, { t: 'play' }>, events: GameEvent[]): void {
  const at = seat.hand.findIndex((h) => h.uid === action.card);
  const card = seat.hand[at];
  if (!card) throw new EngineError('not-in-hand');
  const no = refusal(state, seat, card);
  if (no) throw new EngineError(no);
  const targets = aimAt(state, seat, cardBody(card).target, action.target);
  run(layCard(state, seat, player, at, targets, events));
}

/** Pose une carte de la main sur la table : coût, compteurs, événement. Renvoie l'exécution prête à partir. */
export function layCard(state: RunState, seat: CombatPlayer, player: PlayerRun, at: number, targets: string[], events: GameEvent[]): Exec {
  const card = seat.hand[at]!;
  const body = cardBody(card);
  const cost = costOf(card);
  const paid = typeof cost === 'number' ? Math.min(cost, seat.energy) : cost === 'X' ? seat.energy : 0;
  // Une carte « X » rendue gratuite compte l'énergie restante sans la dépenser.
  const amount = body.cost === 'X' ? seat.energy : 0;
  seat.hand.splice(at, 1);
  seat.energy -= paid;
  const type = cardDef(card.id).type;
  tally(seat, 'cardsThisTurn', 1);
  if (type === 'shot') tally(seat, 'shotsThisTurn', 1);
  player.stats.cardsPlayed++;
  events.push({ e: 'cardPlayed', player: seat.playerId, card: { ...card }, ...(targets[0] ? { target: targets[0] } : {}) });

  const c = newCtx(seat.unit.id, card.id, { targets, x: amount });
  // Relevés avant les effets : un pouvoir ne réagit pas à la carte qui vient de l'installer.
  const hooks = hookKeys(state, seat.unit, 'cardPlayed');
  const stack: Frame[] = [
    { t: 'fx', fx: body.effects, c },
    { t: 'cardDone', card, type, exhaust: body.exhaust ?? false, hooks, c },
  ];
  return newExec(state, events, seat.playerId, stack, { card: { ...card }, paid });
}

function drink(state: RunState, seat: CombatPlayer, player: PlayerRun, action: Extract<Action, { t: 'potion' }>, events: GameEvent[]): void {
  const id = player.potions[action.slot];
  if (!id) throw new EngineError('bad-request');
  const def = potionDef(id);
  const targets = aimAt(state, seat, def.target, action.target);
  player.potions[action.slot] = null;
  events.push({ e: 'potionUsed', player: seat.playerId, id, ...(targets[0] ? { target: targets[0] } : {}) });
  const c = newCtx(seat.unit.id, id, { targets });
  run(newExec(state, events, seat.playerId, [{ t: 'fx', fx: def.effects, c }, { t: 'potionDone', c }]));
}

function choose(state: RunState, player: PlayerRun, action: Extract<Action, { t: 'choose' }>, events: GameEvent[]): void {
  const { pending } = player;
  if (!pending || pending.id !== action.id) throw new EngineError('bad-choice');
  const { uids } = action;
  const chosen = uids.map((uid) => pending.options.find((o) => o.uid === uid));
  if (uids.length < pending.min || uids.length > pending.max || new Set(uids).size !== uids.length || chosen.includes(undefined)) {
    throw new EngineError('bad-choice');
  }
  const x = resumeExec(state, events, pending.resume as Suspended);
  const top = x.stack.at(-1);
  if (top?.t !== 'picked') throw new Error('choix sans suite');
  top.cards = chosen as CardInst[];
  delete player.pending;
  run(x);
}

function setReady(seat: CombatPlayer, on: boolean, events: GameEvent[]): void {
  seat.ready = on;
  events.push({ e: 'ready', player: seat.playerId, on });
}

// ─── Fin de tour et fin de combat ─────────────────────────────────────────────────────────────────
/** Un choix ouvert pendant le déroulé du tour : tout le monde attend sa réponse. */
const turnIsEnding = (state: RunState): boolean =>
  state.players.some((p) => p.pending?.resume !== undefined && (p.pending.resume as Suspended).owner === null);

const everyoneReady = (state: RunState): boolean => {
  const c = combatOf(state);
  return c.side === 'players' && livingPlayers(c).every((p) => p.ready) && !state.players.some((p) => p.pending);
};

/** Après toute action : enchaîne le tour des ennemis si tous sont prêts, clôt le combat s'il est joué, recopie les PV. */
function settle(state: RunState, events: GameEvent[]): void {
  while (!combatOutcome(state) && everyoneReady(state)) run(newExec(state, events, null, endTurnFrames(state)));
  if (combatOutcome(state)) finish(state, events);
  for (const seat of combatOf(state).players) {
    const player = state.players.find((p) => p.id === seat.playerId);
    if (player) player.hp = seat.unit.hp;
  }
}

function finish(state: RunState, events: GameEvent[]): void {
  for (const p of state.players) delete p.pending;
  if (combatOutcome(state) === 'won') {
    const x = newExec(state, events, null, []);
    for (const p of livingPlayers(combatOf(state))) runApart(x, p.playerId, [triggerFrame('combatWon', p.unit)]);
  }
  events.push({ e: 'combatEnd', won: combatOutcome(state) === 'won' });
}
