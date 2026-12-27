/**
 * Les 20 ravitaillements. Contrat : ../types.ts, quotas : docs/SPEC.md § 5.
 * `anytime` rend le ravitaillement utilisable aussi hors combat.
 */
import type { PotionDef } from '../types.ts';

const potions: PotionDef[] = [
  // ─── Communs (9) ────────────────────────────────────────────────────────────────────────────────
  {
    id: 'potion-colle-rapide', name: { fr: 'Colle rapide', en: 'Quick Glue' }, rarity: 'common', target: 'none',
    effects: [{ op: 'plating', n: 12, to: 'self' }],
    art: 'A small yellow glue bottle with a pointed nozzle squeezing a clear bead that bonds a spare plate onto a tank hull',
  },
  {
    id: 'potion-obus-de-secours', name: { fr: 'Obus de secours', en: 'Backup Shell' }, rarity: 'common', target: 'enemy',
    effects: [{ op: 'shot', dmg: 18, pen: 160 }],
    art: 'A single large brass shell with a red tip lying in a padded matchbox lined with cotton wool, ready to be loaded',
  },
  {
    id: 'potion-dissolvant', name: { fr: 'Dissolvant', en: 'Paint Thinner' }, rarity: 'common', target: 'enemy',
    effects: [{ op: 'tear', n: 60, to: 'target' }],
    art: 'A square metal thinner can pouring clear liquid over a plastic armor plate that is melting into soft grey drips',
  },
  {
    id: 'potion-cafe-froid', name: { fr: 'Café froid', en: 'Cold Coffee' }, rarity: 'common', target: 'none',
    effects: [{ op: 'energy', n: 2 }],
    art: 'A chipped enamel mug of cold black coffee with a paintbrush wrongly dipped in it, color swirling on the dark surface',
  },
  {
    id: 'potion-fumigene-de-poche', name: { fr: 'Fumigène de poche', en: 'Pocket Smoke' }, rarity: 'common', target: 'none',
    effects: [{ op: 'status', id: 'fumigene', n: 2, to: 'self' }],
    art: 'A thimble-sized smoke canister rolling on a cutting mat and belching thick white smoke around a small hidden tank silhouette',
  },
  {
    id: 'potion-pansement', name: { fr: 'Pansement adhésif', en: 'Sticking Plaster' }, rarity: 'common', target: 'none',
    effects: [{ op: 'heal', n: 10, to: 'self' }],
    anytime: [{ op: 'heal', n: 10 }],
    art: 'A beige adhesive bandage stuck over a ragged hole in the side of a small round green toy tank with big button-like wheels, edges slightly wrinkled',
  },
  {
    id: 'potion-essence-a-briquet', name: { fr: 'Essence à briquet', en: 'Lighter Fluid' }, rarity: 'common', target: 'enemy',
    effects: [{ op: 'status', id: 'incendie', n: 5, to: 'target' }],
    art: 'A slim lighter fluid tin squirting a stream that ignites in midair into a ribbon of orange flame over a plastic tank',
  },
  {
    id: 'potion-planche-de-decalques', name: { fr: 'Planche de décalques', en: 'Decal Sheet' }, rarity: 'common', target: 'none',
    effects: [{ op: 'draw', n: 3 }],
    art: 'A sheet of colorful decals showing simple animals and stripes floating in a shallow water dish, three of them lifting off',
  },
  {
    id: 'potion-bague-de-visee', name: { fr: 'Bague de visée', en: 'Sighting Ring' }, rarity: 'common', target: 'none',
    effects: [{ op: 'status', id: 'visee', n: 160, to: 'self' }],
    art: 'A tiny knurled brass ring with a glass eyepiece being slipped onto the tip of a long model gun barrel with tweezers',
  },

  // ─── Peu communs (7) ────────────────────────────────────────────────────────────────────────────
  {
    id: 'potion-pate-a-combler', name: { fr: 'Pâte à combler', en: 'Gap Filler' }, rarity: 'uncommon', target: 'none',
    effects: [{ op: 'armor', n: 40, to: 'self', dur: 'combat' }],
    art: 'Two twisted strips of blue and yellow filler putty being kneaded into green and pressed onto the front of a tank hull',
  },
  {
    id: 'potion-bombe-noire', name: { fr: 'Bombe noire', en: 'Black Spray' }, rarity: 'uncommon', target: 'none',
    effects: [{ op: 'status', id: 'aveugle', n: 3, to: 'foes' }],
    art: 'A matte black spray can releasing a dark cloud that coats the periscopes and headlights of a row of miniature tanks',
  },
  {
    id: 'potion-vernis-satine', name: { fr: 'Vernis satiné', en: 'Satin Varnish' }, rarity: 'uncommon', target: 'none',
    effects: [{ op: 'cleanse', to: 'self' }, { op: 'status', id: 'vernis', n: 2, to: 'self' }],
    art: 'A glass jar of clear amber varnish with a wide flat brush, a glossy protective film shining over a freshly coated turret',
  },
  {
    id: 'potion-poignee-de-gravier', name: { fr: 'Poignée de gravier', en: 'Fistful of Gravel' }, rarity: 'uncommon', target: 'enemy',
    effects: [{ op: 'status', id: 'dechenille', n: 2, to: 'target' }, { op: 'status', id: 'enraye', n: 2, to: 'target' }],
    art: 'Coarse model railway gravel poured into the running gear of a plastic tank, one snapped track curling off its wheels',
  },
  {
    id: 'potion-bille-folle', name: { fr: 'Bille folle', en: 'Runaway Marble' }, rarity: 'uncommon', target: 'enemy',
    effects: [{ op: 'shot', dmg: 14, pen: 100, mods: { bounces: 3, bounceDmg: 7, bouncePen: 20 } }],
    art: 'A swirly glass marble ricocheting wildly between plastic armor plates, leaving a zigzag trail of sparks and tiny chipped flakes',
  },
  {
    id: 'potion-godet-de-peinture', name: { fr: 'Godet de peinture', en: 'Paint Cup' }, rarity: 'uncommon', target: 'none',
    effects: [{ op: 'handPick', action: 'upgrade', n: 3 }, { op: 'draw', n: 1 }],
    art: 'A small porcelain palette cup with three wells of bright red, blue and yellow paint, a loaded brush resting across it',
  },
  {
    id: 'potion-colis-postal', name: { fr: 'Colis postal', en: 'Care Package' }, rarity: 'uncommon', target: 'ally',
    effects: [{ op: 'plating', n: 10, to: 'target' }, { op: 'draw', n: 2, to: 'target' }],
    art: 'A small brown cardboard parcel tied with string, dropped beside a tiny tank and bursting open with spare parts and shavings',
  },

  // ─── Rares (4) ──────────────────────────────────────────────────────────────────────────────────
  {
    id: 'potion-durcisseur', name: { fr: 'Durcisseur', en: 'Hardener' }, rarity: 'rare', target: 'none',
    effects: [{ op: 'plating', n: 15, to: 'self' }, { op: 'status', id: 'blocage', n: 2, to: 'self' }],
    art: 'A tiny red dropper bottle releasing one drop onto liquid resin, which crystallizes into a hard glassy shell around a tank',
  },
  {
    id: 'potion-resine-bi-composant', name: { fr: 'Résine bicomposant', en: 'Two-Part Resin' }, rarity: 'rare', target: 'none',
    effects: [{ op: 'handPick', action: 'copy', n: 1 }, { op: 'handPick', action: 'free', n: 1 }],
    art: 'Two small bottles pouring clear and amber liquids into one mixing cup, a pair of identical resin turrets setting beside it',
  },
  {
    id: 'potion-medaille-d-expo', name: { fr: 'Médaille d’exposition', en: 'Show Medal' }, rarity: 'rare', target: 'none',
    effects: [{ op: 'status', id: 'puissance', n: 3, to: 'self' }, { op: 'status', id: 'calibrage', n: 40, to: 'self' }],
    art: 'A round golden medal embossed with a simple tank silhouette, hanging from a striped ribbon around a small gun barrel',
  },
  {
    id: 'potion-kit-complet', name: { fr: 'Kit de restauration', en: 'Restoration Kit' }, rarity: 'rare', target: 'none',
    effects: [{ op: 'heal', n: 25, to: 'self' }],
    anytime: [{ op: 'heal', n: 25 }],
    art: 'A fold-out leather tool roll with tweezers, brushes, files and a glue tube beside a battered tank gleaming half restored',
  },
];

export default potions;
