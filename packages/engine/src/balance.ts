/** Réglages du combat (SPEC § 3). Rien que des nombres : c'est ici qu'on équilibre. Hors combat : run-balance.ts. */

export const PLAYER = {
  draw: 5,
  maxHand: 10,
  /** Cartes jouables par joueur et par tour (limite de sécurité). */
  cardsPerTurn: 100,
} as const;

/** Blindage et pénétration sont en millimètres. */
export const SHOT = {
  /** PEN au moins égale au blindage : l'obus perce toujours. Sinon, points de % perdus par mm manquant. */
  chancePerMm: 2,
  /** Surperforation : +X % de dégâts par palier de mm en trop (Perforant seulement). */
  overStep: 50, overPct: 25,
  /** Dégâts d'obus en plus par Brèche, en %. */
  breachPct: 10,
  /** PEN perdue contre une cible sous `fumigene`, et par un tireur `aveugle`. */
  smokePen: 40,
  blindPen: 40,
  /** Dégâts d'un tireur `enraye`, et contre une cible `fissure`, en %. */
  jammedPct: 75,
  crackedPct: 150,
  /** Blindage perdu par la cible à chaque ricochet ; un petit calibre use moins. */
  wear: 20, wearSmall: 5,
  /** Rebonds par obus, et part des dégâts gardée à chacun, en %. */
  bounces: 1,
  bounceDmgPct: 50,
} as const;
/** Ce que chaque type d'obus a de propre (SPEC § 3.1). */
export const AMMO = {
  /** Explosif : part des dégâts infligée sans percer, et blindage arraché à chaque impact. */
  he: { grazePct: 50, tear: 20 },
  /** Charge creuse : Brèches laissées par une perforation. */
  heat: { breaches: 2 },
  /** Incendiaire : Incendie posé à chaque impact, plus autant que de Brèches si l'obus perce. */
  fire: { burn: 2 },
} as const;
/** Dégâts d'une mine. */
export const MINE = { dmg: 10 } as const;
/** Tourelles : niveau de départ, gain après chaque tir, et ce qu'elles tirent (voir turrets.ts). */
export const TURRET = {
  slots: 4,
  gatling: { level: 3, grow: 1, dmg: 2, pen: 80 },
  mortier: { level: 7, grow: 3, pen: 60 },
  chalumeau: { level: 2, grow: 1 },
  treuil: { level: 4, grow: 1 },
} as const;

/** Renfort gagné sous `dessoude`, en %. */
export const UNSOLDERED_PCT = 75;

/** Règles propres aux tanks codées dans le moteur (SPEC § 3.4) ; le reste est en données dans content/tanks.ts. */
export const TANK_RULE = {
  /** Posture `face` : blindage en plus sur l'Avant. Renvoi : part des dégâts gardée, en %. */
  rempart: { faceArmor: 40, returnDmgPct: 50 },
  /** Une Pièce par tranche de mm arrachés d'un coup à un ennemi. */
  demonteur: { mmPerPart: 20 },
  /** Traversée : mm de PEN au-dessus du blindage. */
  casemate: { throughMargin: 100 },
} as const;

/** Coop : indice = nombre de joueurs − 1 (SPEC § 3.3). */
export const COOP = {
  enemyHp: [1, 2.4, 3.9, 5.6],
  enemyDmg: [1, 1.1, 1.5, 1.45],
  targets: [1, 2, 2, 3],
} as const;
export const byPlayers = (table: readonly number[], players: number): number =>
  table[Math.min(Math.max(players, 1), table.length) - 1] ?? 1;

/**
 * Surrégime : à partir de ce tour, au début de chaque tour des joueurs, tous les ennemis gagnent ceci, de plus en plus (SPEC § 3.2).
 * Le gain doit accélérer : des tourelles atelier font monter le Renfort d'autant à chaque tour, un gain constant ne les rattraperait jamais.
 */
export const OVERDRIVE = { fromTurn: 12, puissance: 2, calibrage: 40 } as const;
/** Combien de fois ce gain est donné au début du tour `turn` : 1, 1, 2, 3, 4… */
export const overdriveStep = (turn: number): number => (turn < OVERDRIVE.fromTurn ? 0 : Math.max(1, turn - OVERDRIVE.fromTurn));

/** Garde-fous contre les boucles de déclencheurs et les valeurs démesurées. */
export const SAFETY = {
  nestedTriggers: 50,
  triggersPerAction: 500,
  segmentsPerShell: 24,
  repeats: 50,
  livingEnemies: 5,
} as const;
