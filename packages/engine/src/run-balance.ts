/** Réglages de la partie hors combat (SPEC § 4). Rien que des nombres : c'est ici qu'on équilibre. */
import type { NodeKind, Rarity, RelicRarity } from './types.ts';

export const START = { scrap: 99, potionSlots: 3 } as const;

export const MAP = {
  floors: 15, // le boss occupe la salle suivante
  cols: 7,
  paths: 6,
  treasureFloor: 9,
  restFloor: 15,
  firstEliteFloor: 6,
  firstRestFloor: 6,
  weakCombats: 3,
  /** Répartition des salles libres, en %. Le combat prend ce qui reste. */
  share: { event: 22, elite: 12, rest: 14, shop: 7 } satisfies Partial<Record<NodeKind, number>>,
} as const;

export type DropRarity = Extract<Rarity, 'common' | 'uncommon' | 'rare'>;
export type RarityOdds = Record<DropRarity, number>;
export const CARD_ODDS = {
  combat: { common: 60, uncommon: 37, rare: 3 },
  elite: { common: 50, uncommon: 40, rare: 10 },
  shop: { common: 54, uncommon: 37, rare: 9 },
  boss: { common: 0, uncommon: 0, rare: 100 },
} as const satisfies Record<string, RarityOdds>;
/** Compensation : chaque commune proposée ajoute `step` points à la chance de rare, remise à `start` dès qu'une rare sort. */
export const RARE_PITY = { start: -2, step: 1, max: 40 } as const;

export const RELIC_ODDS = { common: 50, uncommon: 33, rare: 17 } as const satisfies RarityOdds;
export const POTION_ODDS = { common: 65, uncommon: 25, rare: 10 } as const satisfies RarityOdds;
/** Chance de ravitaillement après un combat : ±step selon que la dernière en a donné ou non. */
export const POTION_DROP = { start: 40, step: 10 } as const;

export const REWARD = {
  cards: 3,
  bossRelics: 3,
  /** Canons proposés après un boss. */
  guns: 3,
  scrap: { combat: [10, 20], elite: [25, 35], boss: [95, 105], treasure: [20, 40] },
  /** Quand la réserve d'artefacts est vide. */
  scrapInsteadOfRelic: 60,
} as const;

export const REST = { healPct: 30, scavenge: 40 } as const;

export const SHOP = {
  /** Types des 5 cartes du tank ; s'il en manque un, n'importe quel type fait l'affaire. */
  tankCards: ['shot', 'shot', 'maneuver', 'maneuver', 'system'],
  neutralCards: 2,
  relics: 2, // plus un de rareté boutique
  potions: 3,
  cardPrice: { common: 50, uncommon: 75, rare: 150 } satisfies RarityOdds,
  relicPrice: { starter: 150, common: 150, uncommon: 250, rare: 300, boss: 300, shop: 150, event: 150, gun: 150 } satisfies Record<RelicRarity, number>,
  potionPrice: { common: 50, uncommon: 75, rare: 100 } satisfies RarityOdds,
  jitterPct: 5,
  salePct: 50,
  removal: 75,
  removalStep: 25,
} as const;
