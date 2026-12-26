/**
 * Physique de l'obus (SPEC § 3.1), partagée par la résolution réelle (effects.ts) et la prévision (preview.ts).
 * Un obus est une suite d'impacts : viser (aim), frapper (strike), puis chercher l'impact suivant (nextHop).
 */
import type { CombatState, Facing, ShotSegment, Unit } from './types.ts';
import type { ReadState, ShotEffect } from './combat-types.ts';
import type { Reader } from './combat-read.ts';
import {
  combatOf, crossfireReady, enemyById, enemyDmgPcts, modOf, neighbourOf, readVal, rightOf, scale, statusOf, tankById, unitById,
} from './combat-read.ts';
import { SHOT, TANK_RULE } from './balance.ts';
import { enemyDef } from './registry.ts';
import { flankArmor, isTank } from './tanks-rules.ts';

/** Obus en vol. Les valeurs sont figées au départ du coup. */
export interface Shell {
  shooter: string;
  /** Dégâts avant les multiplicateurs `pcts`. */
  dmg: number;
  /** PEN sur l'Avant ; `flankPen` s'ajoute sur le Flanc. */
  pen: number;
  flankPen: number;
  pcts: number[];
  pierceChance: number;
  bounces: number;
  bounceDmgPct: number;
  bounceDmg: number;
  bouncePen: number;
  tearOnRicochet: number;
  tearOnPierce: number;
  ignorePlating: boolean;
  flank: boolean;
  force?: 'ricochet' | 'pierce';
  /** Traverse la cible percée : jamais, toujours, ou si la chance était de 100 % (Casemate). */
  through: 'never' | 'always' | 'certain';
  /** Sans voisin, revient sur la même cible (Billard). */
  returnsToTarget: boolean;
  /** Renvoyé par un Rempart. */
  returned: boolean;
}

export function loadShell(r: Reader, eff: ShotEffect): Shell {
  const { s, actor } = r;
  const m = eff.mods ?? {};
  const mod = (key: Parameters<typeof modOf>[2]): number => modOf(s, actor, key);
  const enemy = actor.side === 'enemy' ? enemyDef(actor.def) : undefined;
  const pcts = enemy ? enemyDmgPcts(s, enemy) : [];
  if (statusOf(actor, 'enraye') > 0) pcts.push(SHOT.jammedPct);
  const keep = SHOT.bounceDmgPct + mod('bounceDmgPct');
  return {
    shooter: actor.id,
    dmg: Math.max(0, readVal(r, eff.dmg) + statusOf(actor, 'puissance') + mod('dmg')),
    pen: readVal(r, eff.pen) + statusOf(actor, 'calibrage') + statusOf(actor, 'visee') + mod('pen')
      - (statusOf(actor, 'aveugle') > 0 ? SHOT.blindPen : 0),
    flankPen: mod('flankPen'),
    pcts,
    pierceChance: mod('pierceChance'),
    bounces: Math.max(0, SHOT.bounces + (m.bounces ?? 0) + mod('bounces')),
    // Le pourcentage d'une carte est un total : il remplace celui du tireur s'il est meilleur.
    bounceDmgPct: Math.max(0, keep, m.bounceDmgPct ?? 0),
    bounceDmg: (m.bounceDmg ?? 0) + mod('bounceDmg'),
    bouncePen: (m.bouncePen ?? 0) + mod('bouncePen'),
    tearOnRicochet: (m.tearOnRicochet ?? 0) + mod('tearOnRicochet'),
    tearOnPierce: (m.tearOnPierce ?? 0) + mod('tearOnPierce'),
    ignorePlating: m.ignorePlating ?? false,
    flank: m.flank ?? false,
    ...(m.force ? { force: m.force } : {}),
    through: m.through ? 'always' : isTank(actor, 'casemate') ? 'certain' : 'never',
    returnsToTarget: isTank(actor, 'billard'),
    returned: false,
  };
}

export interface Impact {
  from: string;
  target: Unit;
  why: ShotSegment['why'];
  facing: Facing;
  crossfire: boolean;
  pen: number;
  armor: number;
  chance: number;
  /** Dégâts si l'obus perce : avant Renfort, part absorbée, puis PV touchés (au plus ceux qui restent). */
  dmg: number;
  absorbed: number;
  loss: number;
}

/** Blindage opposé à un obus sur une facette donnée. */
export const armorOn = (s: ReadState, unit: Unit, facing: Facing): number =>
  Math.max(0, facing === 'front' ? unit.armor : flankArmor(s, unit));

/** Étapes 1 à 4 : facette, blindage, PEN, chance ; et les dégâts en cas de percée. */
export function aim(s: ReadState, shell: Shell, from: string, target: Unit, why: Impact['why']): Impact {
  const c = combatOf(s);
  const shooter = unitById(c, shell.shooter);
  const direct = why === 'aimed' || why === 'through';
  const crossfire = direct && shooter !== undefined && crossfireReady(c, shooter, target);
  const facing: Facing = !direct || crossfire || shell.flank || statusOf(target, 'dechenille') > 0 ? 'flank' : 'front';
  const armor = armorOn(s, target, facing);
  const pen = shell.pen + (facing === 'flank' ? shell.flankPen : 0);
  const odds = SHOT.baseChance + SHOT.chancePerPoint * (pen - armor) + shell.pierceChance + modOf(s, target, 'incomingChance')
    - (statusOf(target, 'fumigene') > 0 ? SHOT.smokeChance : 0);
  const chance = shell.force ? (shell.force === 'pierce' ? 100 : 0) : Math.min(100, Math.max(0, odds));
  const dmg = scale(shell.dmg, statusOf(target, 'fissure') > 0 ? [...shell.pcts, SHOT.crackedPct] : shell.pcts);
  const absorbed = shell.ignorePlating ? 0 : Math.min(target.plating, dmg);
  return { from, target, why, facing, crossfire, pen, armor, chance, dmg, absorbed, loss: Math.min(target.hp, dmg - absorbed) };
}

/** Retire jusqu'à n points de blindage ; renvoie ceux vraiment arrachés. */
export function strip(unit: Unit, n: number): number {
  const got = Math.max(0, Math.min(n, unit.armor));
  unit.armor -= got;
  unit.tempArmor = Math.min(unit.tempArmor, unit.armor);
  return got;
}

/** Étape 5 : modifie la cible. Renvoie le blindage arraché. */
export function strike(s: ReadState, shell: Shell, hit: Impact, pierced: boolean): number {
  const c = combatOf(s);
  const { target } = hit;
  const seat = tankById(c, shell.shooter);
  const foe = enemyById(c, target.id);
  if (seat && foe) {
    if (!foe.touchedBy.includes(seat.playerId)) foe.touchedBy.push(seat.playerId);
    if (hit.crossfire) seat.crossfired.push(foe.id);
  }
  if (!pierced) return strip(target, Math.max(0, SHOT.wear + modOf(s, target, 'wear')) + shell.tearOnRicochet);
  target.plating -= hit.absorbed;
  target.hp -= hit.loss;
  if (target.hp <= 0) target.alive = false;
  return strip(target, shell.tearOnPierce);
}

export interface Hop { shell: Shell; from: string; target: Unit; why: Impact['why'] }

/** Étapes 6 et suivantes : où va l'obus après cet impact ? null : il s'arrête là. À appeler après strike. */
export function nextHop(s: ReadState, shell: Shell, hit: Impact, pierced: boolean): Hop | null {
  const c = combatOf(s);
  const { target } = hit;
  if (pierced) {
    if (shell.through === 'never' || (shell.through === 'certain' && hit.chance < 100)) return null;
    const next = rightOf(c, target);
    return next ? { shell, from: target.id, target: next, why: 'through' } : null;
  }
  if (target.side === 'player') return giveBack(s, c, shell, target);
  if (shell.bounces <= 0) return null;
  const next = neighbourOf(c, target) ?? (shell.returnsToTarget && target.alive ? target : undefined);
  if (!next) return null;
  const spent: Shell = {
    ...shell,
    bounces: shell.bounces - 1,
    dmg: Math.max(0, scale(shell.dmg, [shell.bounceDmgPct]) + shell.bounceDmg),
    pen: shell.pen + shell.bouncePen,
  };
  return { shell: spent, from: target.id, target: next, why: 'bounce' };
}

/**
 * Renvoi du Rempart : l'obus repart vers son tireur avec la moitié des dégâts qu'il portait. Il devient celui du
 * Rempart, dont les bonus de rebond s'appliquent ; seuls des rebonds en plus lui permettent de continuer ensuite.
 */
function giveBack(s: ReadState, c: CombatState, shell: Shell, tank: Unit): Hop | null {
  const shooter = unitById(c, shell.shooter);
  if (!isTank(tank, 'rempart') || !shooter?.alive || shooter.side !== 'enemy') return null;
  const mod = (key: Parameters<typeof modOf>[2]): number => modOf(s, tank, key);
  const keep = Math.max(0, TANK_RULE.rempart.returnDmgPct + mod('bounceDmgPct'));
  const back: Shell = {
    shooter: tank.id,
    dmg: Math.max(0, scale(scale(shell.dmg, shell.pcts), [keep]) + mod('bounceDmg')),
    pen: shell.pen + mod('bouncePen'),
    flankPen: mod('flankPen'),
    pcts: [],
    pierceChance: mod('pierceChance'),
    bounces: Math.max(0, mod('bounces')),
    bounceDmgPct: Math.max(0, SHOT.bounceDmgPct + mod('bounceDmgPct')),
    bounceDmg: mod('bounceDmg'),
    bouncePen: mod('bouncePen'),
    tearOnRicochet: mod('tearOnRicochet'),
    tearOnPierce: mod('tearOnPierce'),
    ignorePlating: shell.ignorePlating,
    flank: false,
    through: 'never',
    returnsToTarget: false,
    returned: true,
  };
  return { shell: back, from: tank.id, target: shooter, why: 'return' };
}
