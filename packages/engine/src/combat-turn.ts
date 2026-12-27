/** Déroulé d'un tour (SPEC § 3.2), découpé en étapes que l'interprète enchaîne. */
import type { CombatPlayer, HookState, RunState, StatusId, Trigger, Unit } from './types.ts';
import type { Exec, Frame } from './combat-types.ts';
import { announceAll, lockTargets, moveOf } from './ai.ts';
import { OVERDRIVE, overdriveStep, PLAYER } from './balance.ts';
import { combatOf, enemyById, livingEnemies, livingPlayers, modOf, statusOf, tankById, TURN_TALLIES, unitById, unitId } from './combat-read.ts';
import { addStatus, blowMines, draw, exhaustCard, gainPlating, heal, loseHp, newCtx, runApart, settled } from './effects.ts';
import type { HookFilter } from './hooks.ts';
import { cardBody, tankDef } from './registry.ts';
import { fireTurrets } from './turrets.ts';
import { STATUS_IDS, STATUSES } from './statuses.ts';

const step = (name: Extract<Frame, { t: 'step' }>['step'], unit = ''): Frame => ({ t: 'step', step: name, unit });
export const triggerFrame = (on: Trigger, unit: Unit, targets: string[] = [], only?: HookFilter): Frame =>
  ({ t: 'trigger', on, unit: unit.id, c: newCtx(unit.id, unit.def, { targets }), ...(only ? { only } : {}) });

/** Fin du tour des joueurs. */
export function playersEndFrames(s: RunState): Frame[] {
  const tanks = livingPlayers(combatOf(s)).map((p) => p.unit);
  return [
    ...tanks.flatMap((u) => [triggerFrame('turnEnd', u, [], 'gear'), step('upkeep', u.id), step('turrets', u.id), step('endHand', u.id), step('endClean', u.id)]),
    ...tanks.map((u) => step('decay', u.id)), // toute l'équipe à la fois : l'ordre des joueurs ne change pas les durées
  ];
}
/** Fin du tour des joueurs, tour des ennemis, puis début du tour suivant. */
export const endTurnFrames = (s: RunState): Frame[] => [...playersEndFrames(s), step('enemySide')];

export function runStep(x: Exec, f: Extract<Frame, { t: 'step' }>): void {
  const c = combatOf(x.s);
  if (livingEnemies(c).length === 0) return; // combat gagné : le tour s'arrête là
  if (f.step === 'enemySide') {
    c.side = 'enemies';
    x.ev.push({ e: 'turnStart', turn: c.turn, side: 'enemies' });
    // Tout le camp à la fois : le Renfort, le Blindage ou le Fumigène offerts par un voisin pendant ce tour serviront face aux joueurs.
    for (const e of livingEnemies(c)) { wane(x, e, 'fumigene'); shed(x, e); }
    // Un ennemi arrivé pendant ce tour n'agit qu'au suivant.
    for (const e of livingEnemies(c)) x.after.push(step('enemyStart', e.id), step('enemyMove', e.id), step('enemyEnd', e.id));
    x.after.push(step('newTurn'));
    return;
  }
  if (f.step === 'newTurn') { newTurn(x); return; }

  const unit = unitById(c, f.unit);
  if (!unit?.alive) return;
  const p = tankById(c, f.unit);
  const enemy = enemyById(c, f.unit);
  switch (f.step) {
    case 'refresh': if (p) refresh(x, p); break;
    case 'draw': if (p) drawHand(x, p); break;
    case 'upkeep': upkeep(x, unit); break;
    case 'turrets': if (p) fireTurrets(x, p, undefined, true); break;
    case 'endHand': x.after.push(triggerFrame('turnEnd', unit, [], 'hand')); break;
    case 'endClean': if (p) clean(x, p); break;
    case 'decay': decay(x, unit); break;
    case 'enemyStart':
      if (!enemy) break;
      resetHooks([...enemy.hookState, ...(enemy.powers ?? []).map((power) => power.state)]);
      burn(x, enemy);
      if (enemy.alive) x.after.push(triggerFrame('turnStart', enemy, enemy.targets.map(unitId)));
      break;
    case 'enemyMove': {
      if (!enemy) break;
      // Il roule sur ce qu'on a posé devant lui avant d'agir.
      if (statusOf(unit, 'mine') > 0) { blowMines(x, unit); if (unit.alive) x.after.push(step('enemyMove', unit.id)); break; }
      const move = moveOf(enemy);
      x.ev.push({ e: 'enemyMove', unit: enemy.id, move: move.id });
      if (move.effects.length > 0) x.after.push({ t: 'fx', fx: move.effects, c: newCtx(enemy.id, enemy.def, { targets: lockTargets(x.s, enemy) }) });
      break;
    }
    case 'enemyEnd':
      if (!enemy) break;
      x.after.push(triggerFrame('turnEnd', enemy, enemy.targets.map(unitId)), step('upkeep', enemy.id), step('decay', enemy.id));
      break;
  }
}

const resetHooks = (states: Iterable<HookState>): void => { for (const state of states) state.turn = 0; };

/** Une charge de moins à une altération à durée. */
function wane(x: Exec, u: Unit, id: StatusId): void {
  if (statusOf(u, id) > 0) addStatus(x, u, id, -1);
}
/** Ce qu'une unité perd au début du tour de son camp : Renfort (Arc-boutement sert, puis perd 1) et blindage temporaire. */
function shed(x: Exec, u: Unit): void {
  const kept = statusOf(u, 'blocage') > 0 ? u.plating : Math.min(u.plating, Math.max(0, modOf(x.s, u, 'platingKept')));
  if (kept < u.plating) {
    x.ev.push({ e: 'plating', unit: u.id, n: kept - u.plating });
    u.plating = kept;
  }
  wane(x, u, 'blocage');
  if (u.tempArmor !== 0) {
    x.ev.push({ e: 'armor', unit: u.id, n: -u.tempArmor, reason: 'expire' });
    u.armor -= u.tempArmor;
    u.tempArmor = 0;
  }
}
function burn(x: Exec, u: Unit): void {
  const fire = statusOf(u, 'incendie');
  if (fire > 0) {
    loseHp(x, u, fire, 'incendie', newCtx(u.burnedBy ?? u.id, 'incendie')); // ce que le feu détruit revient à qui l'a mis
    const kept = u.side === 'enemy' && combatOf(x.s).players.some((p) => modOf(x.s, p.unit, 'keepFire') > 0);
    if (!kept) addStatus(x, u, 'incendie', -1);
  }
}
/** Soudure puis Réparation, à la fin du tour. */
function upkeep(x: Exec, u: Unit): void {
  gainPlating(x, u, statusOf(u, 'soudure'), newCtx(u.id, 'soudure'));
  const crew = statusOf(u, 'reparation');
  if (crew > 0) {
    heal(x, u, crew);
    addStatus(x, u, 'reparation', -1);
  }
}
const TIMED: readonly StatusId[] = STATUS_IDS.filter((id) => STATUSES[id].decays === 'end');
/** Fin du tour : une charge de moins aux altérations à durée, sauf Fumigène et Arc-boutement, décomptés au début du tour suivant. */
function decay(x: Exec, u: Unit): void {
  for (const id of TIMED) wane(x, u, id);
  if (statusOf(u, 'elan') > 0) addStatus(x, u, 'elan', -statusOf(u, 'elan'));
}

function refresh(x: Exec, p: CombatPlayer): void {
  resetHooks([...Object.values(p.hookState), ...p.powers.map((power) => power.state)]);
  for (const key of TURN_TALLIES) delete p.counters[key];
  p.ready = false;
  p.stanceUsed = false;
  p.crossfired = [];
  if (combatOf(x.s).turn > 1) { // rien n'a encore été gagné ni posé au premier tour
    wane(x, p.unit, 'fumigene');
    shed(x, p.unit);
    burn(x, p.unit);
  }
  // `counters.energy` et `counters.draw` : ce qui a été reçu trop tard au tour précédent.
  p.energy = Math.max(0, tankDef(p.unit.def).energy + modOf(x.s, p.unit, 'energy') + (p.counters.energy ?? 0));
  delete p.counters.energy;
}
function drawHand(x: Exec, p: CombatPlayer): void {
  const n = PLAYER.draw + modOf(x.s, p.unit, 'draw') + (p.counters.draw ?? 0);
  delete p.counters.draw;
  const innate = combatOf(x.s).turn === 1 ? p.draw.filter((card) => cardBody(card).innate).length : 0;
  draw(x, p, Math.max(0, n, innate), newCtx(p.unit.id, p.unit.def));
}
/** Volatile, puis défausse de la main sauf cartes Conservées. */
function clean(x: Exec, p: CombatPlayer): void {
  const keepAll = modOf(x.s, p.unit, 'retainHand') > 0;
  const hand = p.hand;
  p.hand = [];
  for (const card of hand) {
    const body = cardBody(card);
    if (body.ethereal) exhaustCard(x, p, card, newCtx(p.unit.id, card.id));
    else if (body.retain || card.retainOnce || keepAll) p.hand.push(settled(card));
    else p.discard.push(settled(card));
  }
}

/** Tous les ennemis annoncent, puis chaque joueur ouvre son tour. Un choix ouvert par l'un ne bloque pas les autres. */
function newTurn(x: Exec): void {
  const c = combatOf(x.s);
  announceAll(x.s);
  c.turn++;
  c.side = 'players';
  for (const e of c.enemies) e.touchedBy = [];
  x.ev.push({ e: 'turnStart', turn: c.turn, side: 'players' });
  if (c.turn >= OVERDRIVE.fromTurn) overdrive(x);
  openTurn(x, ['turnStart']);
}
/** Surrégime : passé un certain tour, tout le camp ennemi se renforce à chaque tour. Aucun combat ne peut durer indéfiniment. */
function overdrive(x: Exec): void {
  const c = combatOf(x.s);
  x.ev.push({ e: 'overdrive', turn: c.turn });
  for (const e of livingEnemies(c)) {
    addStatus(x, e, 'puissance', OVERDRIVE.puissance * overdriveStep(combatOf(x.s).turn));
    addStatus(x, e, 'calibrage', OVERDRIVE.calibrage * overdriveStep(combatOf(x.s).turn));
  }
}
export function openTurn(x: Exec, triggers: Trigger[]): void {
  const each = (frames: (unit: Unit) => Frame[]): void => {
    for (const p of livingPlayers(combatOf(x.s))) if (p.unit.alive) runApart(x, p.playerId, frames(p.unit));
  };
  // Trois passes : l'énergie ou les cartes offertes par un allié arrivent après la remise à neuf.
  each((u) => [step('refresh', u.id)]);
  each((u) => [step('draw', u.id)]);
  each((u) => triggers.map((on) => triggerFrame(on, u)));
}
