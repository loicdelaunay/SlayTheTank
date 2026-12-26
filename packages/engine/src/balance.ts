/** Réglages du combat (SPEC § 3). Rien que des nombres : c'est ici qu'on équilibre. Hors combat : run-balance.ts. */

export const PLAYER = {
  draw: 5,
  maxHand: 10,
  /** Cartes jouables par joueur et par tour (limite de sécurité). */
  cardsPerTurn: 100,
} as const;

export const SHOT = {
  /** Chance de percer quand PEN = blindage, et points gagnés par point d'écart. */
  baseChance: 50,
  chancePerPoint: 10,
  /** Points de % perdus contre une cible sous `fumigene`. */
  smokeChance: 20,
  /** PEN perdue par un tireur `aveugle`. */
  blindPen: 2,
  /** Dégâts d'un tireur `enraye`, et contre une cible `fissure`, en %. */
  jammedPct: 75,
  crackedPct: 150,
  /** Blindage perdu par la cible à chaque ricochet. */
  wear: 1,
  /** Rebonds par obus, et part des dégâts gardée à chacun, en %. */
  bounces: 1,
  bounceDmgPct: 50,
} as const;

/** Renfort gagné sous `dessoude`, en %. */
export const UNSOLDERED_PCT = 75;

/** Règles propres aux tanks codées dans le moteur (SPEC § 3.4) ; le reste est en données dans content/tanks.ts. */
export const TANK_RULE = {
  /** Posture `face` : blindage en plus sur l'Avant. Renvoi : part des dégâts gardée, en %. */
  rempart: { faceArmor: 3, returnDmgPct: 50 },
  /** Pièces par point de blindage arraché à un ennemi. */
  demonteur: { partsPerTear: 1 },
} as const;

/** Coop : indice = nombre de joueurs − 1 (SPEC § 3.3). */
export const COOP = {
  enemyHp: [1, 2.05, 3.15, 4.4],
  enemyDmg: [1, 1.1, 1.5, 1.45],
  targets: [1, 2, 2, 3],
} as const;
export const byPlayers = (table: readonly number[], players: number): number =>
  table[Math.min(Math.max(players, 1), table.length) - 1] ?? 1;

/** Surrégime : à partir de ce tour, au début de chaque tour des joueurs, tous les ennemis gagnent ceci (SPEC § 3.2). */
export const OVERDRIVE = { fromTurn: 12, puissance: 2, calibrage: 2 } as const;

/** Garde-fous contre les boucles de déclencheurs et les valeurs démesurées. */
export const SAFETY = {
  nestedTriggers: 50,
  triggersPerAction: 500,
  segmentsPerShell: 24,
  repeats: 50,
  livingEnemies: 5,
} as const;
