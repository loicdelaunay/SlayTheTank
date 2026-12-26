/**
 * Rencontres, de gauche à droite. L'ordre compte : un obus qui ricoche part vers le voisin de DROITE ; seul le dernier de
 * la file renvoie vers la gauche. Placer une cible fragile juste après un gros blindage est donc une occasion offerte.
 * Ids : a<acte><w|n|e|b>-<nom> (weak, normal, elite, boss).
 */
import type { EncounterDef } from '../types.ts';

const KIND = { w: 'weak', n: 'normal', e: 'elite', b: 'boss' } as const;

function enc(act: 1 | 2 | 3, kind: keyof typeof KIND, name: string, enemies: string[], w?: number): EncounterDef {
  return { id: `a${act}${kind}-${name}`, act, kind: KIND[kind], enemies, ...(w === undefined ? {} : { w }) };
}

const encounters: EncounterDef[] = [
  // ─── Acte I : L'Établi ───
  enc(1, 'w', 'deux-moustiques', ['moustique', 'moustique']),
  enc(1, 'w', 'fond-de-boite', ['rebut', 'rebut', 'rebut']),
  enc(1, 'w', 'capsule-et-moustique', ['capsule', 'moustique']),
  enc(1, 'w', 'premier-feu', ['briquet', 'rebut']),
  enc(1, 'w', 'colle-et-rebut', ['englueur', 'moustique']),

  enc(1, 'n', 'forteresse-et-moustique', ['moustique', 'forteresse'], 1.5), // la scène de référence
  enc(1, 'n', 'poste-d-observation', ['forteresse', 'guetteur']),
  enc(1, 'n', 'point-de-colle', ['englueur', 'briquet']),
  enc(1, 'n', 'atelier-de-poncage', ['ponceuse', 'moustique', 'rebut']),
  enc(1, 'n', 'feu-d-artifice', ['petard', 'capsule', 'moustique']),
  enc(1, 'n', 'meche-longue', ['forteresse', 'petard']),
  enc(1, 'n', 'nuee-de-moustiques', ['moustique', 'moustique', 'rebut']),
  enc(1, 'n', 'capsules', ['capsule', 'capsule', 'rebut']),
  enc(1, 'n', 'chaud-devant', ['briquet', 'ponceuse']),
  enc(1, 'n', 'main-d-oeuvre', ['rebut', 'englueur', 'guetteur']),
  enc(1, 'n', 'papier-de-verre', ['ponceuse', 'capsule']),

  enc(1, 'e', 'compresseur', ['compresseur']),
  enc(1, 'e', 'chantier', ['rebut', 'contremaitre', 'rebut']),
  enc(1, 'e', 'herisson', ['herisson']),

  enc(1, 'b', 'presse', ['presse']),
  enc(1, 'b', 'etau', ['etau']),

  // ─── Acte II : Le Grenier ───
  enc(2, 'w', 'trou-dans-le-pull', ['mite', 'mite']),
  enc(2, 'w', 'parade', ['tambour-major', 'souris']),
  enc(2, 'w', 'carton-du-haut', ['carton-pate', 'mite']),
  enc(2, 'w', 'decorations', ['boule-de-noel', 'souris']),
  enc(2, 'w', 'coffre-a-jouets', ['boite-a-diable', 'mite']),

  enc(2, 'n', 'fanfare', ['tambour-major', 'boite-a-diable']),
  enc(2, 'n', 'gare-de-triage', ['locotracteur', 'souris']),
  enc(2, 'n', 'convoi', ['carton-pate', 'locotracteur']),
  enc(2, 'n', 'sapin-range', ['boule-de-noel', 'boule-de-noel', 'mite']),
  enc(2, 'n', 'champ-magnetique', ['aimant', 'carton-pate']),
  enc(2, 'n', 'jour-de-lessive', ['repasseuse', 'souris']),
  enc(2, 'n', 'linge-mite', ['mite', 'repasseuse']),
  enc(2, 'n', 'paravent', ['carton-pate', 'boule-de-noel', 'souris']),
  enc(2, 'n', 'poles-opposes', ['aimant', 'aimant'], 0.8),
  enc(2, 'n', 'sous-les-combles', ['mite', 'souris', 'mite']),
  enc(2, 'n', 'manivelles', ['boite-a-diable', 'carton-pate']),

  enc(2, 'e', 'bal-des-mites', ['mite', 'gramophone', 'mite']),
  enc(2, 'e', 'casse-noix', ['casse-noix']),
  enc(2, 'e', 'gigogne', ['gigogne']),

  enc(2, 'b', 'grand-circuit', ['grand-circuit']),
  enc(2, 'b', 'coucou', ['coucou']),

  // ─── Acte III : La Vitrine ───
  enc(3, 'w', 'paire-assortie', ['serie-limitee', 'serie-limitee']),
  enc(3, 'w', 'vitre-et-laiton', ['nez-de-laiton', 'tesson']),
  enc(3, 'w', 'eclats-de-chrome', ['chrome', 'tesson']),
  enc(3, 'w', 'menage-de-printemps', ['plumeau', 'nez-de-laiton']),
  enc(3, 'w', 'imitation-et-eclat', ['contrefacon', 'tesson']),

  enc(3, 'n', 'serie-complete', ['serie-limitee', 'serie-limitee', 'serie-limitee']),
  enc(3, 'n', 'sur-son-socle', ['socle', 'serie-limitee']),
  enc(3, 'n', 'sous-les-projecteurs', ['chrome', 'projecteur']),
  enc(3, 'n', 'galerie-des-glaces', ['chrome', 'chrome']),
  enc(3, 'n', 'faux-et-usage-de-faux', ['contrefacon', 'contrefacon']),
  enc(3, 'n', 'vitrerie', ['tesson', 'vitrier', 'tesson']),
  enc(3, 'n', 'batterie-de-laiton', ['vitrier', 'nez-de-laiton']),
  enc(3, 'n', 'poussiere-de-marbre', ['socle', 'plumeau']),
  enc(3, 'n', 'authentique-ou-pas', ['contrefacon', 'projecteur']),
  enc(3, 'n', 'menage-en-grand', ['plumeau', 'chrome']),
  enc(3, 'n', 'piece-de-musee', ['tesson', 'socle']),

  enc(3, 'e', 'piece-unique', ['piece-unique']),
  enc(3, 'e', 'remise-des-prix', ['juge', 'serie-limitee']),
  enc(3, 'e', 'ballerine', ['ballerine']),

  enc(3, 'b', 'collectionneur', ['collectionneur']),
  enc(3, 'b', 'chef-d-oeuvre', ['chef-d-oeuvre']),
];

export default encounters;
