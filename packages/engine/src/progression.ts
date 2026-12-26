/**
 * Progression d'un compte, hors partie : chaque tank gagne de l'expérience, et ses niveaux débloquent peu à peu des cartes et
 * des artefacts (SPEC § 4.1). Les cartes et artefacts neutres débloqués servent ensuite à tous les tanks.
 */
import type { TankId } from './types.ts';

export interface TrackStep { level: number; cards: readonly string[]; relics: readonly string[] }
export type TankXp = Partial<Record<TankId, number>>;

export const TANK_IDS: readonly TankId[] = ['casemate', 'billard', 'rempart', 'demonteur'];
/** Expérience totale à atteindre pour les niveaux 1 à 10. */
export const LEVEL_XP: readonly number[] = [0, 100, 300, 600, 1000, 1500, 2100, 2800, 3600, 4500];
export const MAX_TANK_LEVEL = LEVEL_XP.length;
/** Ce que rapporte une partie, gagnée ou non ; +10 % par palier de difficulté. */
export const XP = { floor: 10, elite: 25, boss: 75, win: 150, perDifficultyPct: 10 } as const;

const step = (level: number, cards: string[], relics: string[] = []): TrackStep => ({ level, cards, relics });

export const TRACKS: Readonly<Record<TankId, readonly TrackStep[]>> = {
  casemate: [
    step(2, ['casemate-tracante', 'casemate-ecrouteuse', 'casemate-telemetre']),
    step(3, [], ['relic-loupe-frontale', 'casemate-bipied']),
    step(4, ['casemate-balayer', 'casemate-embrocher', 'casemate-aligner-les-figurines']),
    step(5, ['neutral-seche-cheveux'], ['relic-compas-a-pointes', 'shop-pince-de-precision']),
    step(6, ['casemate-compter-les-trous', 'casemate-obus-sous-le-coude', 'casemate-tout-le-convoi']),
    step(7, ['casemate-coup-de-foret'], ['relic-pointe-diamant']),
    step(8, ['casemate-silence-radio', 'casemate-tube-en-laiton']),
    step(9, ['neutral-main-sure'], ['relic-carnet-balistique']),
    step(10, ['casemate-un-seul-obus'], ['casemate-table-de-tir']),
  ],
  billard: [
    step(2, ['billard-contourner', 'billard-rustine', 'billard-trois-bandes']),
    step(3, [], ['relic-bille-d-acier', 'billard-bande']),
    step(4, ['billard-poudre-aux-yeux', 'billard-passe-passe', 'billard-cadence-folle']),
    step(5, ['neutral-carnet-d-angles'], ['relic-toupie-lestee', 'relic-petit-ventilateur']),
    step(6, ['billard-serie-en-cours', 'billard-vitesse-de-pointe', 'billard-etincelles']),
    step(7, ['billard-grele-de-plombs'], ['boss-plateau-tournant']),
    step(8, ['billard-table-rase', 'billard-bille-fetiche']),
    step(9, ['neutral-theoreme-du-rebond'], ['relic-rangee-de-dominos']),
    step(10, ['billard-coup-du-siecle'], ['billard-triangle']),
  ],
  rempart: [
    step(2, ['rempart-cale-en-carton', 'rempart-epaule-contre-epaule', 'rempart-paravent']),
    step(3, [], ['relic-support-en-liege', 'rempart-jupes']),
    step(4, ['rempart-demi-tour', 'rempart-colle-lente', 'rempart-pointe-de-proue']),
    step(5, ['neutral-voile-aerographe'], ['relic-tampon-amortisseur', 'relic-coque-doublee']),
    step(6, ['rempart-detour-pesant', 'rempart-larguer-du-lest', 'rempart-vitrine']),
    step(7, ['rempart-arracher-sa-plaque'], ['boss-carapace-de-plomb']),
    step(8, ['rempart-avalanche-de-tole', 'rempart-stratifie-maison']),
    step(9, ['neutral-lame-neuve'], ['relic-vernis-craqueleur']),
    step(10, ['rempart-cloche-de-verre'], ['rempart-miroir']),
  ],
  demonteur: [
    step(2, ['demonteur-boulon-de-fronde', 'demonteur-coup-de-main', 'demonteur-aimant-de-recup']),
    step(3, [], ['relic-aimant-de-poche', 'demonteur-bac']),
    step(4, ['demonteur-fouille-du-bac', 'demonteur-allumette-longue', 'demonteur-garantie-expiree']),
    step(5, ['neutral-fond-de-tiroir'], ['relic-electro-aimant', 'relic-seringue-de-resine']),
    step(6, ['demonteur-demontage-a-chaud', 'demonteur-trophee-demonte', 'demonteur-moteur-deux-temps']),
    step(7, ['demonteur-refection-totale'], ['shop-lot-en-vrac']),
    step(8, ['demonteur-batterie-sur-ressorts', 'demonteur-grappe-vide']),
    step(9, ['neutral-vider-le-pot'], ['relic-fer-a-souder']),
    step(10, ['demonteur-desossage-integral'], ['demonteur-etau']),
  ],
};

/** Niveau (1 à 10) atteint avec `xp` points. */
export function levelForXp(xp: number): number {
  let level = 1;
  while (level < MAX_TANK_LEVEL && xp >= (LEVEL_XP[level] ?? Infinity)) level++;
  return level;
}

/** Avancement dans le niveau en cours : points acquis et points nécessaires (need = 0 au niveau maximal). */
export function levelProgress(xp: number): { level: number; have: number; need: number } {
  const level = levelForXp(xp), from = LEVEL_XP[level - 1] ?? 0, to = LEVEL_XP[level];
  return { level, have: xp - from, need: to === undefined ? 0 : to - from };
}

export function xpForRun(r: { floors: number; elites: number; bosses: number; won: boolean; difficulty: number }): number {
  const base = r.floors * XP.floor + r.elites * XP.elite + r.bosses * XP.boss + (r.won ? XP.win : 0);
  return Math.floor((base * (100 + r.difficulty * XP.perDifficultyPct)) / 100);
}

/** Ce que débloquent les niveaux franchis entre deux totaux d'expérience, dans l'ordre. */
export const unlocksBetween = (tank: TankId, before: number, after: number): TrackStep[] => {
  const from = levelForXp(before), to = levelForXp(after);
  return TRACKS[tank].filter((s) => s.level > from && s.level <= to);
};

/** Ids des cartes et artefacts encore verrouillés pour ce compte : à passer à createRun. */
export const lockedIds = (xp: TankXp): string[] =>
  TANK_IDS.flatMap((tank) => TRACKS[tank].filter((s) => s.level > levelForXp(xp[tank] ?? 0)).flatMap((s) => [...s.cards, ...s.relics]));

const WHERE = new Map(TANK_IDS.flatMap((tank) => TRACKS[tank].flatMap((s) => [...s.cards, ...s.relics].map((id) => [id, { tank, level: s.level }] as const))));
/** Tank et niveau qui débloquent cet élément, ou undefined s'il est disponible dès le départ. */
export const unlockedBy = (id: string): { tank: TankId; level: number } | undefined => WHERE.get(id);
