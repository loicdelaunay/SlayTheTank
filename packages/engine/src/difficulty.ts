/** Niveaux de difficulté 0 à 10, cumulatifs (SPEC § 4). Fonctions pures, partagées par la partie et le combat. */
import type { EnemyDef } from './types.ts';

export const MAX_DIFFICULTY = 10;

export interface EnemyScaling {
  /** Multiplicateur des dégâts d'obus et directs (1 = inchangé). */
  dmg: number;
  /** Multiplicateur des PV. */
  hp: number;
  /** Blindage et PEN ajoutés. */
  armor: number;
  pen: number;
}

/** Renforcement d'un ennemi selon son rang. Une unité invoquée (`minion`) suit la règle des ennemis normaux. */
export function enemyScaling(difficulty: number, tier: EnemyDef['tier']): EnemyScaling {
  const boss = tier === 'boss';
  const elite = tier === 'elite';
  const dmgFrom = boss ? 4 : elite ? 3 : 2;
  const again = boss ? 8 : 7;
  return {
    dmg: difficulty >= dmgFrom ? 1.15 : 1,
    // Les combats s'allongent en deux temps : avec les dégâts du rang, puis avec un blindage plus épais.
    hp: difficulty >= again ? 1.2 : difficulty >= dmgFrom ? 1.1 : 1,
    armor: difficulty >= again ? 20 : 0,
    pen: difficulty >= 10 ? 20 : 0,
  };
}

/** Multiplicateur du poids des élites sur la carte. */
export const eliteWeight = (difficulty: number): number => (difficulty >= 1 ? 1.6 : 1);
/** Part des PV manquants rendue au début des actes 2 et 3. */
export const actHealPct = (difficulty: number): number => (difficulty >= 5 ? 50 : 75);
/** PV de départ, en % du maximum. */
export const startHpPct = (difficulty: number): number => (difficulty >= 6 ? 90 : 100);
/** Vrai si une Panne « Rouille » est glissée dans le deck de départ. */
export const startsRusty = (difficulty: number): boolean => difficulty >= 9;
