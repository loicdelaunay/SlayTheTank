/** Règles propres aux quatre tanks (SPEC § 3.4) qui ne tiennent pas dans des données. */
import type { CombatPlayer, GameEvent, Stance, TankId, Unit } from './types.ts';
import type { ReadState } from './combat-types.ts';
import { TANK_RULE } from './balance.ts';
import { combatOf, tankById } from './combat-read.ts';

export const isTank = (unit: Unit, id: TankId): boolean => unit.side === 'player' && unit.def === id;

/** Blindage du Flanc : moitié de l'Avant, arrondie en dessous ; 0 pour un Rempart en posture `face`. */
export function flankArmor(s: ReadState, unit: Unit): number {
  if (isTank(unit, 'rempart') && tankById(combatOf(s), unit.id)?.stance === 'face') return 0;
  return Math.floor(unit.armor / 2);
}

/** Change la posture d'un Rempart. `face` ajoute du blindage avant, repris en la quittant. Faux si rien ne change. */
export function enterStance(ev: GameEvent[], seat: CombatPlayer, is: Stance): boolean {
  const { unit } = seat;
  if (!isTank(unit, 'rempart') || seat.stance === is) return false;
  seat.stance = is;
  ev.push({ e: 'stance', player: seat.playerId, is });
  const n = is === 'face' ? TANK_RULE.rempart.faceArmor : -Math.min(TANK_RULE.rempart.faceArmor, unit.armor);
  if (n !== 0) {
    unit.armor += n;
    unit.tempArmor = Math.min(unit.tempArmor, unit.armor);
    ev.push({ e: 'armor', unit: unit.id, n, reason: 'effect' });
  }
  return true;
}

/** Récupération : Pièces d'un Démonteur quand son équipe arrache n points de blindage à un ennemi. */
export const salvageParts = (seat: CombatPlayer, n: number): number =>
  isTank(seat.unit, 'demonteur') ? Math.floor(n / TANK_RULE.demonteur.mmPerPart) : 0;
