/**
 * Les 80 artefacts. Contrat : ../types.ts, quotas : docs/SPEC.md § 5.
 * Deux contraintes de forme : aucun déclencheur n'ouvre de choix de carte (il interromprait un tour en
 * cours), et un déclencheur qui pourrait se relancer lui-même porte une limite `perTurn`, `perCombat` ou `every`.
 */
import type { RelicDef } from '../types.ts';

// ─── Départ (4) : chacun renforce la règle propre de son tank dès le premier combat ───────────────
const starters: RelicDef[] = [
  {
    id: 'casemate-lunette', name: { fr: 'Lunette de pointage', en: 'Gunner’s Scope' }, rarity: 'starter', tank: 'casemate',
    // Rapproche des 100 % qui déclenchent la Traversée ; même monnaie que l'Affût.
    hooks: [{ on: 'turnStart', do: [{ op: 'status', id: 'visee', n: 40, to: 'self' }] }],
    flavor: { fr: 'Fond de bouteille, mais fond de bouteille gradué.', en: 'Bottle glass, but graduated bottle glass.' },
    art: 'A miniature brass gun sight with a glowing round glass lens, standing on a green cutting mat next to a tiny screwdriver',
  },
  {
    id: 'billard-craie', name: { fr: 'Craie bleue', en: 'Blue Chalk' }, rarity: 'starter', tank: 'billard',
    mods: { bouncePen: 20 },
    hooks: [{ on: 'ricochet', perTurn: 1, do: [{ op: 'draw', n: 1 }, { op: 'plating', n: 4, to: 'self' }] }],
    flavor: { fr: 'Sur la bouche du canon, avant chaque coup.', en: 'On the muzzle, before every shot.' },
    art: 'A worn cube of blue billiard chalk leaving powder on the muzzle of a tiny tank gun, blue dust hanging in the light',
  },
  {
    id: 'rempart-plaque', name: { fr: 'Plaque cabossée', en: 'Dented Plate' }, rarity: 'starter', tank: 'rempart',
    hooks: [{ on: 'deflect', perTurn: 1, do: [{ op: 'plating', n: 2, to: 'self' }] }],
    flavor: { fr: 'Elle a servi. C’est bon signe.', en: 'It has seen use. That is a good sign.' },
    art: 'A thick bent steel-grey plastic plate covered in round dents, strapped with wire to the nose of a heavy model tank',
  },
  {
    id: 'demonteur-pince', name: { fr: 'Pince coupante', en: 'Sprue Nippers' }, rarity: 'starter', tank: 'demonteur',
    hooks: [{ on: 'combatStart', do: [{ op: 'tear', n: 40, to: 'foes' }, { op: 'parts', n: 2 }] }],
    flavor: { fr: 'Tout est une grappe si on insiste.', en: 'Everything is a sprue if you squeeze hard enough.' },
    art: 'Red-handled sprue nippers biting a small armor plate clean off a grey plastic hull, the cut piece falling away',
  },
];

// ─── Communs (22, dont 2 coop) ────────────────────────────────────────────────────────────────────
const commons: RelicDef[] = [
  {
    id: 'relic-cale-a-poncer', name: { fr: 'Cale à poncer', en: 'Sanding Block' }, rarity: 'common',
    hooks: [{ on: 'combatStart', do: [{ op: 'tear', n: 40, to: 'randomFoe' }] }],
    flavor: { fr: 'Quelqu’un commence toujours plus lisse que les autres.', en: 'Someone always starts smoother than the rest.' },
    art: 'A cork sanding block wrapped in worn abrasive paper resting on a half-smoothed plastic armor plate, pale dust around it',
  },
  {
    id: 'relic-loupe-frontale', name: { fr: 'Loupe frontale', en: 'Head Magnifier' }, rarity: 'common',
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'visee', n: 100, to: 'self' }] }],
    flavor: { fr: 'On a l’air bête. On voit très bien.', en: 'You look silly. You see everything.' },
    art: 'A black headband magnifier with two flip-down lenses lying on a workbench, enlarging a tiny tank wheel behind the glass',
  },
  {
    id: 'relic-pot-entame', name: { fr: 'Pot entamé', en: 'Half-Used Pot' }, rarity: 'common',
    hooks: [{ on: 'turnStart', onTurn: 2, do: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }] }],
    flavor: { fr: 'Le premier coup de pinceau ne compte pas.', en: 'The first brushstroke never counts.' },
    art: 'A small glass pot of yellow paint, half empty, with dried drips down its side and a crusty open lid beside it',
  },
  {
    id: 'relic-tapis-de-decoupe', name: { fr: 'Tapis de découpe', en: 'Cutting Mat' }, rarity: 'common',
    mods: { platingKept: 4 },
    flavor: { fr: 'Il a déjà tout encaissé.', en: 'It has already taken every hit there is.' },
    art: 'A thick green self-healing cutting mat with a faded grid, curled at one corner and scarred by hundreds of knife marks',
  },
  {
    id: 'relic-chatterton', name: { fr: 'Rouleau de chatterton', en: 'Electrical Tape' }, rarity: 'common',
    hooks: [{ on: 'hpLost', perCombat: 1, do: [{ op: 'plating', n: 9, to: 'self' }] }],
    flavor: { fr: 'Réparation définitive depuis 1987.', en: 'A permanent fix since 1987.' },
    art: 'A fat roll of glossy black electrical tape with a loose end stuck across a jagged hole in a small plastic hull',
  },
  {
    id: 'relic-bille-d-acier', name: { fr: 'Bille d’acier', en: 'Steel Bearing' }, rarity: 'common',
    hooks: [{ on: 'ricochet', perTurn: 1, do: [{ op: 'damage', n: 4, to: 'target' }] }],
    flavor: { fr: 'Elle roule toujours du bon côté.', en: 'It always rolls the right way.' },
    art: 'One mirror-polished steel ball bearing sitting in a shallow dent on a grey plastic plate, reflecting a workbench lamp',
  },
  {
    id: 'relic-cure-dent', name: { fr: 'Cure-dent taillé', en: 'Whittled Toothpick' }, rarity: 'common',
    mods: { flankPen: 40 },
    flavor: { fr: 'Pour les recoins. Tous les recoins.', en: 'For the gaps. All of the gaps.' },
    art: 'A sharpened wooden toothpick poking precisely into the narrow gap between two side skirts of a small olive model tank',
  },
  {
    id: 'relic-chiffon-d-atelier', name: { fr: 'Chiffon d’atelier', en: 'Shop Rag' }, rarity: 'common',
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'vernis', n: 1, to: 'self' }] }],
    flavor: { fr: 'De quelle couleur était-il ? Oui.', en: 'What color was it? Yes.' },
    art: 'A crumpled cotton rag stained with dozens of paint colors, draped over the turret of a clean, freshly wiped model tank',
  },
  {
    id: 'relic-support-en-liege', name: { fr: 'Support en liège', en: 'Cork Stand' }, rarity: 'common',
    mods: { combatHeal: 2 },
    onPickup: [{ op: 'maxHp', n: 5 }],
    flavor: { fr: 'Il a connu une grande bouteille.', en: 'It once knew a great bottle.' },
    art: 'A wine cork with a metal pin holding up a tiny tank turret to dry, standing upright on a wooden workbench',
  },
  {
    id: 'relic-boite-de-vis', name: { fr: 'Boîte de vis', en: 'Tin of Screws' }, rarity: 'common',
    onPickup: [{ op: 'scrap', n: 80 }, { op: 'potion' }],
    flavor: { fr: 'Aucune n’a la bonne taille. Toutes ont un prix.', en: 'None of them fit. All of them sell.' },
    art: 'A dented round tin crammed with mismatched tiny screws, nuts and washers, a few spilled out around it on bare wood',
  },
  {
    id: 'relic-aimant-de-poche', name: { fr: 'Aimant de poche', en: 'Pocket Magnet' }, rarity: 'common',
    mods: { scrapPct: 25 },
    flavor: { fr: 'Marche aussi sur les clés du voisin.', en: 'Also works on the neighbour’s keys.' },
    art: 'A small red horseshoe magnet bristling with metal filings, tiny bolts and a bent paper clip clinging to its two tips',
  },
  {
    id: 'relic-pinceau-triple-zero', name: { fr: 'Pinceau triple zéro', en: 'Triple-Zero Brush' }, rarity: 'common',
    onPickup: [{ op: 'deck', action: 'upgrade', n: 1 }, { op: 'deck', action: 'upgrade', n: 1, random: true }],
    flavor: { fr: 'Trois poils, dont deux d’accord.', en: 'Three hairs, two of them in agreement.' },
    art: 'An extremely fine paintbrush with a needle-thin tip dotting a drop of red paint onto a miniature tank hatch handle',
  },
  {
    id: 'relic-pistolet-a-colle', name: { fr: 'Pistolet à colle', en: 'Glue Gun' }, rarity: 'common',
    hooks: [{ on: 'cardPlayed', if: { k: 'cardType', is: 'maneuver' }, every: 4, do: [{ op: 'status', id: 'calibrage', n: 20, to: 'self' }] }],
    flavor: { fr: 'Il fixe les idées aussi.', en: 'It makes ideas stick, too.' },
    art: 'A chunky blue hot-glue gun with a molten amber drop at its nozzle, thin glue strings trailing onto a plastic gear',
  },
  {
    id: 'relic-sac-a-chutes', name: { fr: 'Sac à chutes', en: 'Offcut Bag' }, rarity: 'common',
    hooks: [{ on: 'exhausted', do: [{ op: 'plating', n: 4, to: 'self' }] }],
    flavor: { fr: 'Rien ne se perd, tout s’entasse.', en: 'Nothing is wasted. Everything piles up.' },
    art: 'A small canvas pouch spilling grey plastic sprue scraps and trimmed offcuts, tied half shut with a piece of string',
  },
  {
    id: 'relic-enclume-de-poche', name: { fr: 'Enclume de poche', en: 'Pocket Anvil' }, rarity: 'common',
    hooks: [{ on: 'cardPlayed', if: { k: 'cardCost', gte: 2 }, perTurn: 1, do: [{ op: 'plating', n: 5, to: 'self' }] }],
    flavor: { fr: 'Ruine les poches. Vaut le coup.', en: 'Ruins pockets. Worth it.' },
    art: 'A thumb-sized jeweller\'s anvil with a flattened strip of brass on top and a tiny hammer leaning against its side',
  },
  {
    id: 'relic-lampe-d-etabli', name: { fr: 'Lampe d’établi', en: 'Bench Lamp' }, rarity: 'common',
    hooks: [{ on: 'turnEnd', if: { k: 'counter', of: 'energy', gte: 1 }, do: [{ op: 'plating', n: 5, to: 'self' }] }],
    flavor: { fr: 'Elle éclaire surtout ce qui n’est pas fini.', en: 'It mostly lights up what is unfinished.' },
    art: 'A green articulated desk lamp bending over an unfinished model tank, casting a warm circle of light on scattered parts',
  },
  {
    id: 'relic-toupie-lestee', name: { fr: 'Toupie lestée', en: 'Weighted Top' }, rarity: 'common',
    hooks: [{ on: 'deflect', perTurn: 2, do: [{ op: 'status', id: 'visee', n: 40, to: 'self' }] }],
    flavor: { fr: 'Plus on la pousse, mieux elle tient.', en: 'The harder you push, the straighter it stands.' },
    art: 'A brass spinning top balanced upright on its point, blurred by rotation, deflecting a small shell off its polished rim',
  },
  {
    id: 'relic-boite-d-allumettes', name: { fr: 'Boîte d’allumettes', en: 'Matchbox' }, rarity: 'common',
    hooks: [{ on: 'pierce', perCombat: 1, do: [{ op: 'status', id: 'incendie', n: 4, to: 'target' }] }],
    flavor: { fr: 'Le plastique n’aime pas ça. Le modéliste non plus.', en: 'Plastic hates it. So does the modeller.' },
    art: 'An open plain cardboard matchbox with red-tipped matches, one of them lit and leaning toward a small plastic tank wheel',
  },
  {
    id: 'relic-fiole-graduee', name: { fr: 'Fiole graduée', en: 'Measuring Vial' }, rarity: 'common',
    hooks: [{ on: 'potionUsed', do: [{ op: 'energy', n: 1 }, { op: 'plating', n: 5, to: 'self' }] }],
    flavor: { fr: 'Trois gouttes. Bon, quatre.', en: 'Three drops. Fine, four.' },
    art: 'A slim glass vial with plain measuring lines, filled with blue thinner, a pipette hanging above with one falling drop',
  },
  {
    id: 'relic-petards-de-fete', name: { fr: 'Pétards de fête', en: 'Party Poppers' }, rarity: 'common',
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'reactif', n: 2, to: 'self' }] }],
    flavor: { fr: 'Homologués pour les anniversaires et les flancs.', en: 'Rated for birthdays and flanks.' },
    art: 'Small red paper firecrackers glued in neat rows along the hull side of a model tank like explosive bricks, one fuse sparking',
  },
  {
    id: 'relic-telephone-a-ficelle', name: { fr: 'Téléphone à ficelle', en: 'Tin-Can Phone' }, rarity: 'common', coopOnly: true,
    hooks: [{ on: 'crossfire', perTurn: 1, do: [{ op: 'plating', n: 4, to: 'team' }] }],
    flavor: { fr: '« Tu le vois ? — Non, lui non plus. »', en: '“Can you see it?” “No. It cannot see me either.”' },
    art: 'Two empty tin cans joined by a taut string stretched between the hatches of two little model tanks of different colors',
  },
  {
    id: 'relic-boite-d-echange', name: { fr: 'Boîte d’échange', en: 'Swap Box' }, rarity: 'common', coopOnly: true,
    hooks: [{ on: 'combatStart', do: [{ op: 'draw', n: 1, to: 'team' }, { op: 'plating', n: 3, to: 'team' }] }],
    flavor: { fr: 'Une tourelle contre trois roues et ton goûter.', en: 'One turret for three wheels and your snack.' },
    art: 'A shoebox split by cardboard dividers, holding sorted spare turrets, wheels and hatches in several colors, two tweezers reaching in',
  },
];

// ─── Peu communs (18 : 4 de tank, 2 coop, 12 pour tous) ───────────────────────────────────────────
const uncommons: RelicDef[] = [
  {
    id: 'casemate-bipied', name: { fr: 'Bipied télescopique', en: 'Telescoping Bipod' }, rarity: 'uncommon', tank: 'casemate',
    hooks: [{ on: 'turnEnd', if: { k: 'counter', of: 'energy', gte: 1 }, do: [{ op: 'plating', n: { per: 4, of: 'energy' }, to: 'self' }] }],
    flavor: { fr: 'Ne rien faire, mais très stable.', en: 'Doing nothing, very steadily.' },
    art: 'A tiny metal bipod with telescoping legs propping up the very long gun barrel of a low turretless model tank destroyer',
  },
  {
    id: 'billard-bande', name: { fr: 'Bande en caoutchouc', en: 'Rubber Cushion' }, rarity: 'uncommon', tank: 'billard',
    mods: { bounceDmg: 2, bouncePen: 20 },
    flavor: { fr: 'Prélevée sur une vraie table. On a couru.', en: 'Taken from a real table. We ran.' },
    art: 'A strip of green felt-covered rubber cushion bent into a curve, a shell bouncing off it with a bright impact flash',
  },
  {
    id: 'rempart-jupes', name: { fr: 'Jupes à charnières', en: 'Hinged Skirts' }, rarity: 'uncommon', tank: 'rempart',
    hooks: [
      { on: 'turnEnd', if: { k: 'stance', is: 'face' }, do: [{ op: 'plating', n: 4, to: 'self' }] },
      { on: 'turnStart', if: { k: 'stance', is: 'mobile' }, do: [{ op: 'status', id: 'visee', n: 40, to: 'self' }] },
    ],
    flavor: { fr: 'Fermées, on boude. Ouvertes, on danse.', en: 'Shut for sulking. Open for dancing.' },
    art: 'Side armor skirts of a heavy model tank swinging open on small brass hinges, showing the road wheels hidden behind them',
  },
  {
    id: 'demonteur-bac', name: { fr: 'Bac à pièces', en: 'Parts Tray' }, rarity: 'uncommon', tank: 'demonteur',
    hooks: [{ on: 'combatStart', do: [{ op: 'parts', n: 3 }] }],
    flavor: { fr: 'Rangé par taille, puis par rancune.', en: 'Sorted by size, then by grudge.' },
    art: 'A plastic compartment tray full of sorted gears, bolts, wheels and armor bits, the crane hook of a tiny engineer tank dipping in',
  },
  {
    id: 'relic-equerre-commune', name: { fr: 'Équerre commune', en: 'Shared Set Square' }, rarity: 'uncommon', coopOnly: true,
    hooks: [{ on: 'crossfire', do: [{ op: 'tear', n: 20, to: 'target' }] }],
    flavor: { fr: 'Deux lignes de tir, un angle droit, un problème.', en: 'Two lines of fire, one right angle, one problem.' },
    art: 'A steel set square on a cutting mat with a tiny tank parked at each end, both guns aimed at its inner corner',
  },
  {
    id: 'relic-brancard-miniature', name: { fr: 'Brancard miniature', en: 'Tiny Stretcher' }, rarity: 'uncommon', coopOnly: true,
    hooks: [
      { on: 'allyDown', do: [{ op: 'energy', n: 2 }, { op: 'draw', n: 2 }] },
      { on: 'combatStart', do: [{ op: 'plating', n: 6, to: 'allies' }] },
    ],
    flavor: { fr: 'Trop petit pour un tank. L’intention compte.', en: 'Too small for a tank. It is the thought that counts.' },
    art: 'A tiny stretcher made of toothpicks and gauze with a broken plastic tank turret lying on it, wrapped in a small bandage',
  },
  {
    id: 'relic-pointe-diamant', name: { fr: 'Pointe diamant', en: 'Diamond Tip' }, rarity: 'uncommon',
    mods: { pen: 20 },
    flavor: { fr: 'Raye le verre, l’acier et les certitudes.', en: 'Scratches glass, steel and certainty.' },
    art: 'A metal engraving scriber with a sparkling diamond tip cutting a bright groove into a dark steel-colored armor plate',
  },
  {
    id: 'relic-couches-fines', name: { fr: 'Couches fines', en: 'Thin Coats' }, rarity: 'uncommon',
    hooks: [{ on: 'platingGained', every: 6, do: [{ op: 'armor', n: 20, to: 'self', dur: 'combat' }] }],
    flavor: { fr: 'Laisser sécher. Recommencer. Vieillir.', en: 'Let dry. Repeat. Grow old.' },
    art: 'A cutaway plastic plate showing many thin stacked paint layers in different colors, a wide flat brush adding one more on top',
  },
  {
    id: 'relic-lime-aiguille', name: { fr: 'Lime aiguille', en: 'Needle File' }, rarity: 'uncommon',
    mods: { tearOnRicochet: 20 },
    flavor: { fr: 'Ce qui ne perce pas use.', en: 'If it does not pierce, it wears.' },
    art: 'A slender metal needle file grinding a bright notch into the edge of a thick plastic armor plate, shavings falling below',
  },
  {
    id: 'relic-album-photo', name: { fr: 'Album de rebonds', en: 'Bounce Album' }, rarity: 'uncommon',
    hooks: [{ on: 'combatWon', do: [{ op: 'heal', n: { per: 1, of: 'ricochetsThisCombat', max: 6 }, to: 'self' }] }],
    flavor: { fr: 'Page 3 : celui qui a failli marcher.', en: 'Page 3: the one that nearly worked.' },
    art: 'An open photo album with small snapshots of shells bouncing off tank armor, held in place by black paper corners',
  },
  {
    id: 'relic-seringue-de-resine', name: { fr: 'Seringue de résine', en: 'Resin Syringe' }, rarity: 'uncommon',
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'reparation', n: 2, to: 'self' }] }],
    flavor: { fr: 'Ça va piquer un peu. Moi, surtout.', en: 'This may sting a little. Mostly me.' },
    art: 'A plastic syringe injecting clear honey-colored resin into a deep crack on a model tank hull, the seam filling and glistening',
  },
  {
    id: 'relic-compas-a-pointes', name: { fr: 'Compas à pointes', en: 'Dividers' }, rarity: 'uncommon',
    hooks: [{ on: 'pierce', every: 5, do: [{ op: 'energy', n: 1 }] }],
    flavor: { fr: 'Cinq trous alignés : un motif.', en: 'Five holes in a row: that is a pattern.' },
    art: 'A pair of steel drafting dividers stepping along a grey armor plate, leaving a row of five evenly spaced pierced holes',
  },
  {
    id: 'relic-electro-aimant', name: { fr: 'Électroaimant', en: 'Electromagnet' }, rarity: 'uncommon',
    hooks: [{ on: 'tear', do: [{ op: 'plating', n: { per: 0.05, of: 'x' }, to: 'self' }] }],
    flavor: { fr: 'Ce qui était à toi me va très bien.', en: 'What was yours looks great on me.' },
    art: 'A copper-wound electromagnet wired to a small battery, yanking scraps of armor plate through the air toward its glowing core',
  },
  {
    id: 'relic-petit-ventilateur', name: { fr: 'Petit ventilateur', en: 'Desk Fan' }, rarity: 'uncommon',
    hooks: [{ on: 'turnStart', every: 3, do: [{ op: 'status', id: 'incendie', n: 2, to: 'foes' }] }],
    flavor: { fr: 'Il chasse les vapeurs. Vers eux.', en: 'It blows the fumes away. At them.' },
    art: 'A little retro desk fan blowing glowing embers and curls of smoke toward a line of tiny plastic tanks',
  },
  {
    id: 'relic-classeur-a-decalques', name: { fr: 'Classeur à décalques', en: 'Decal Binder' }, rarity: 'uncommon',
    mods: { rewardCards: 1 },
    flavor: { fr: 'Classé par une logique perdue depuis.', en: 'Filed under a system since forgotten.' },
    art: 'An open ring binder with clear plastic sleeves holding colorful decal sheets of simple animal and shape silhouettes',
  },
  {
    id: 'relic-valise-en-mousse', name: { fr: 'Valise en mousse', en: 'Foam-Lined Case' }, rarity: 'uncommon',
    mods: { potionSlots: 1 },
    onPickup: [{ op: 'potion' }],
    flavor: { fr: 'Chaque chose a son trou.', en: 'A hole for everything.' },
    art: 'An open carrying case lined with grey foam, custom cutouts snugly holding paint pots, a glue tube and one brass shell',
  },
  {
    id: 'relic-canif-trois-lames', name: { fr: 'Canif trois lames', en: 'Three-Blade Penknife' }, rarity: 'uncommon',
    hooks: [{
      on: 'cardPlayed', perTurn: 1,
      if: { k: 'all', cs: [{ k: 'cardType', is: 'shot' }, { k: 'counter', of: 'shotsThisTurn', gte: 3 }] },
      do: [{ op: 'shot', dmg: 9, pen: 120, to: 'randomFoe' }],
    }],
    flavor: { fr: 'La troisième lame est toujours la bonne.', en: 'The third blade is always the right one.' },
    art: 'A red pocket knife with three short blades fanned open, each blade reflecting a small muzzle flash, on dark wood',
  },
  {
    id: 'relic-tampon-amortisseur', name: { fr: 'Tampon amortisseur', en: 'Shock Pad' }, rarity: 'uncommon',
    hooks: [{ on: 'pierced', perTurn: 1, do: [{ op: 'plating', n: 6, to: 'self' }] }],
    flavor: { fr: 'Le premier trou réveille.', en: 'The first hole wakes you up.' },
    art: 'A square of dense orange foam rubber squashed between two hull plates, absorbing a red shell stuck halfway into it',
  },
];

// ─── Rares (14 : 4 de tank, 1 coop, 9 pour tous) ──────────────────────────────────────────────────
const rares: RelicDef[] = [
  {
    id: 'casemate-table-de-tir', name: { fr: 'Table de tir', en: 'Firing Table' }, rarity: 'rare', tank: 'casemate',
    mods: { overpenPct: 15 },
    hooks: [{ on: 'kill', do: [{ op: 'status', id: 'visee', n: 80, to: 'self' }] }],
    flavor: { fr: 'Le calcul est juste. La cible, moins.', en: 'The maths is right. The target is wrong.' },
    art: 'A folding wooden plotting board with curved trajectory lines, a slide rule and a pencil, a low tank destroyer parked beside it',
  },
  {
    id: 'billard-triangle', name: { fr: 'Triangle de casse', en: 'Break Rack' }, rarity: 'rare', tank: 'billard',
    mods: { bounces: 1 },
    hooks: [{ on: 'ricochet', every: 4, do: [{ op: 'energy', n: 1 }] }],
    flavor: { fr: 'On annonce la poche, puis on improvise.', en: 'Call the pocket, then improvise.' },
    art: 'A wooden billiard triangle holding tightly packed steel ball bearings on green felt, a tiny light tank lined up to break them',
  },
  {
    id: 'rempart-miroir', name: { fr: 'Plaque miroir', en: 'Mirror Plate' }, rarity: 'rare', tank: 'rempart',
    hooks: [{ on: 'deflect', do: [{ op: 'damage', n: { per: 0.05, of: 'armor' }, to: 'target' }] }],
    flavor: { fr: 'Ils se voient tirer. Ça vexe.', en: 'They get to watch themselves shoot. It stings.' },
    art: 'A mirror-polished sloped armor plate on a heavy model tank, reflecting an incoming shell and the bright flash of its impact',
  },
  {
    id: 'demonteur-etau', name: { fr: 'Étau d’établi', en: 'Bench Vise' }, rarity: 'rare', tank: 'demonteur',
    mods: { tearOnPierce: 20 },
    flavor: { fr: 'Serrer jusqu’à ce que ça devienne des pièces.', en: 'Tighten until it turns into parts.' },
    art: 'A heavy blue cast-iron bench vise crushing a grey plastic tank hull, armor plates popping off and bending under pressure',
  },
  {
    id: 'relic-diorama-geant', name: { fr: 'Diorama géant', en: 'Giant Diorama' }, rarity: 'rare', coopOnly: true,
    hooks: [{ on: 'turnStart', do: [{ op: 'plating', n: 3, to: 'team' }] }],
    flavor: { fr: 'Assez de décor pour tout le monde.', en: 'Enough scenery for everyone.' },
    art: 'A big cardboard diorama of a ruined street with foam rubble walls, several small tanks of different colors sheltering behind them',
  },
  {
    id: 'relic-photogravure', name: { fr: 'Planche photogravée', en: 'Photo-Etched Sheet' }, rarity: 'rare',
    mods: { armor: 20 },
    flavor: { fr: 'Un dixième de millimètre d’orgueil.', en: 'A tenth of a millimetre of pride.' },
    art: 'A thin brass photo-etched sheet with intricate grilles and tiny brackets, one delicate piece being bent off with flat tweezers',
  },
  {
    id: 'relic-troisieme-main', name: { fr: 'Troisième main', en: 'Third Hand' }, rarity: 'rare',
    hooks: [{ on: 'turnStart', every: 2, do: [{ op: 'draw', n: 1 }] }],
    flavor: { fr: 'Elle, au moins, ne tremble pas.', en: 'This one, at least, does not shake.' },
    art: 'A weighted metal stand with two jointed arms and alligator clips holding a tank turret and a gun barrel in the air',
  },
  {
    id: 'relic-obus-porte-bonheur', name: { fr: 'Obus porte-bonheur', en: 'Lucky Shell' }, rarity: 'rare',
    hooks: [{ on: 'turnStart', every: 3, do: [{ op: 'status', id: 'visee', n: 200, to: 'self' }] }],
    flavor: { fr: 'On le ressort toujours du trou, on l’essuie, on recommence.', en: 'Pull it out of the hole, wipe it off, use it again.' },
    art: 'A polished brass shell on a keyring chain with a small green four-leaf clover painted on its side, gleaming under warm light',
  },
  {
    id: 'relic-coque-doublee', name: { fr: 'Coque doublée', en: 'Double Hull' }, rarity: 'rare',
    mods: { wear: -20, startPlating: 5 },
    flavor: { fr: 'Une maquette dans la maquette.', en: 'A model inside a model.' },
    art: 'A model tank hull sawn in half to reveal a second smaller hull nested tightly inside it, clean cut edges showing both layers',
  },
  {
    id: 'relic-rangee-de-dominos', name: { fr: 'Rangée de dominos', en: 'Domino Row' }, rarity: 'rare',
    hooks: [{ on: 'kill', do: [{ op: 'shot', dmg: 16, pen: 160, to: 'randomFoe' }] }],
    flavor: { fr: 'Un seul suffit, si on sait lequel.', en: 'One is enough, if you know which.' },
    art: 'A curved row of blank white dominoes toppling one after another toward a small plastic tank waiting at the end of the line',
  },
  {
    id: 'relic-carnet-balistique', name: { fr: 'Carnet balistique', en: 'Ballistics Log' }, rarity: 'rare',
    hooks: [{ on: 'ricochet', perTurn: 1, perCombat: 4, do: [{ op: 'status', id: 'calibrage', n: 20, to: 'self' }] }],
    flavor: { fr: 'Échouer, noter, percer.', en: 'Fail, write it down, pierce.' },
    art: 'A battered leather logbook bound with a rubber band, a flattened deformed shell used as a bookmark sticking out of its pages',
  },
  {
    id: 'relic-boite-sous-blister', name: { fr: 'Boîte sous blister', en: 'Shrink-Wrapped Kit' }, rarity: 'rare',
    hooks: [{ on: 'hpLost', if: { k: 'counter', of: 'hp', lte: 25 }, perCombat: 1, do: [{ op: 'cleanse', to: 'self' }, { op: 'plating', n: 20, to: 'self' }] }],
    flavor: { fr: 'On s’était juré de ne jamais l’ouvrir.', en: 'We swore we would never open it.' },
    art: 'A pristine sealed model kit box in shiny shrink wrap with a plain tank silhouette on the lid, one corner of the film torn',
  },
  {
    id: 'relic-fer-a-souder', name: { fr: 'Fer à souder', en: 'Soldering Iron' }, rarity: 'rare',
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'soudure', n: 3, to: 'self' }] }],
    flavor: { fr: 'Prendre par le manche. Toujours par le manche.', en: 'Hold the handle. Always the handle.' },
    art: 'A hot soldering iron resting in a coiled spring stand, its glowing tip melting a silver bead onto two joined brass plates',
  },
  {
    id: 'relic-vernis-craqueleur', name: { fr: 'Vernis craqueleur', en: 'Crackle Medium' }, rarity: 'rare',
    hooks: [{ on: 'pierce', perTurn: 1, do: [{ op: 'status', id: 'fissure', n: 1, to: 'target' }] }],
    flavor: { fr: 'Cent ans d’usure en dix minutes.', en: 'A hundred years of wear in ten minutes.' },
    art: 'A turret side covered in a web of dry crackled paint spreading outward from one round shell hole, a small varnish jar nearby',
  },
];

// ─── Boss (10) : puissants, avec une vraie contrepartie ───────────────────────────────────────────
const bosses: RelicDef[] = [
  {
    id: 'boss-moteur-gonfle', name: { fr: 'Moteur gonflé', en: 'Souped-Up Motor' }, rarity: 'boss',
    mods: { energy: 1, armor: -20 },
    flavor: { fr: 'On a retiré le poids inutile. Et l’utile.', en: 'We removed the dead weight. And some of the live weight.' },
    art: 'An oversized toy electric motor with copper coils crammed into a small tank hull, armor plates unbolted and lying around it',
  },
  {
    id: 'boss-colle-perimee', name: { fr: 'Colle périmée', en: 'Expired Glue' }, rarity: 'boss',
    mods: { energy: 1 },
    hooks: [{ on: 'combatStart', do: [{ op: 'addCard', card: 'malus-bavure', n: 1, where: 'draw' }, { op: 'addCard', card: 'malus-eclat', n: 1, where: 'draw' }] }],
    flavor: { fr: 'Prend tout de suite. Surtout aux doigts.', en: 'Bonds instantly. Mostly to fingers.' },
    art: 'A swollen crusty tube of yellowed glue bursting at the seam, sticky strands trapping several loose tank wheels around it',
  },
  {
    id: 'boss-rechaud-a-alcool', name: { fr: 'Réchaud à alcool', en: 'Spirit Stove' }, rarity: 'boss',
    mods: { energy: 1 },
    hooks: [{ on: 'turnStart', onTurn: 1, do: [{ op: 'status', id: 'incendie', n: 3, to: 'self' }] }],
    flavor: { fr: 'Chauffe la soupe, le moteur et le siège.', en: 'Heats the soup, the engine and the seat.' },
    art: 'A small brass alcohol burner with a blue flame strapped under the engine deck of a plastic tank, its rear edge softening',
  },
  {
    id: 'boss-dossier-de-concours', name: { fr: 'Dossier de concours', en: 'Contest Entry' }, rarity: 'boss',
    mods: { energy: 1 },
    hooks: [{ on: 'combatStart', do: [{ op: 'armor', n: 20, to: 'foes', dur: 'combat' }] }],
    flavor: { fr: 'Catégorie supérieure. Les autres aussi savent coller.', en: 'Upper bracket. Everyone there can glue, too.' },
    art: 'A glossy finished tank model on a polished wooden plinth under a spotlight, surrounded by taller, more heavily armored rival models',
  },
  {
    id: 'boss-canon-fendu', name: { fr: 'Canon fendu', en: 'Split Barrel' }, rarity: 'boss',
    mods: { dmg: 4, pen: -40 },
    flavor: { fr: 'Moins précis. Beaucoup plus convaincant.', en: 'Less accurate. Far more persuasive.' },
    art: 'A huge tank gun barrel split open lengthwise like a peeled banana, smoke and orange sparks pouring from the ragged gap',
  },
  {
    id: 'boss-carapace-de-plomb', name: { fr: 'Carapace de plomb', en: 'Lead Carapace' }, rarity: 'boss',
    mods: { armor: 80, draw: -1 },
    flavor: { fr: 'L’étagère a cédé en premier.', en: 'The shelf gave way first.' },
    art: 'A small model tank buried under thick overlapping sheets of dull grey lead, its suspension flattened and the wooden shelf bending',
  },
  {
    id: 'boss-tourelle-bloquee', name: { fr: 'Tourelle bloquée', en: 'Locked Turret' }, rarity: 'boss',
    mods: { retainHand: 1, draw: -1 },
    flavor: { fr: 'Collée trop tôt. On ne lâche plus rien.', en: 'Glued too early. Nothing leaves now.' },
    art: 'A tank turret glued solid to its hull by a thick ring of hardened glue, a wrench jammed uselessly against its side',
  },
  {
    id: 'boss-carnet-de-commandes', name: { fr: 'Carnet de commandes', en: 'Order Book' }, rarity: 'boss',
    mods: { draw: 2, startPlating: 4, noScrap: 1 },
    flavor: { fr: 'Trois mois de retard, payé en visibilité.', en: 'Three months behind, paid in exposure.' },
    art: 'A fat spiral notebook stuffed with loose paper slips and paper clips, squashing an empty coin purse on a cluttered workbench',
  },
  {
    id: 'boss-colle-instantanee', name: { fr: 'Colle instantanée', en: 'Instant Glue' }, rarity: 'boss',
    mods: { pen: 40, dmg: 4, noRestHeal: 1 },
    flavor: { fr: 'Plus rien ne bouge. Plus rien ne se répare.', en: 'Nothing moves. Nothing gets mended either.' },
    art: 'A tiny precision glue bottle dripping onto a gun barrel joint, the frosted white bond spreading like ice over the turret',
  },
  {
    id: 'boss-plateau-tournant', name: { fr: 'Plateau tournant', en: 'Turntable' }, rarity: 'boss',
    mods: { bounces: 2, bounceDmg: 4, bouncePen: 40, armor: -20 },
    flavor: { fr: 'Présente bien tous les angles. Tous.', en: 'Shows off every angle. Every single one.' },
    art: 'A tan model tank spinning on a round display turntable with motion blur, shells bouncing off it in several directions',
  },
];

// ─── Boutique (7) ─────────────────────────────────────────────────────────────────────────────────
const shops: RelicDef[] = [
  {
    id: 'shop-carte-de-fidelite', name: { fr: 'Carte de fidélité', en: 'Loyalty Card' }, rarity: 'shop',
    mods: { shopPct: -25 },
    flavor: { fr: 'Dix grappes achetées, la onzième aussi.', en: 'Buy ten sprues, buy the eleventh.' },
    art: 'A creased cardboard loyalty card with ten round holes punched in it, held by a tiny plastic crew figure on a shop counter',
  },
  {
    id: 'shop-pince-de-precision', name: { fr: 'Pince de précision', en: 'Precision Nippers' }, rarity: 'shop',
    onPickup: [{ op: 'deck', action: 'remove', n: 2 }],
    flavor: { fr: 'Le meilleur ajout, c’est la découpe.', en: 'The best addition is a clean cut.' },
    art: 'Slim single-blade cutters with black grips snipping two surplus parts off a plastic sprue, the pieces dropping into a bin',
  },
  {
    id: 'shop-compresseur-muet', name: { fr: 'Compresseur muet', en: 'Silent Compressor' }, rarity: 'shop',
    hooks: [{ on: 'cardPlayed', if: { k: 'cardType', is: 'system' }, do: [{ op: 'draw', n: 1 }, { op: 'plating', n: 4, to: 'self' }] }],
    flavor: { fr: 'Muet. Enfin, il marmonne.', en: 'Silent. Well, it mutters.' },
    art: 'A compact red air compressor with a round blank gauge and a coiled hose leading to an airbrush, sitting on rubber feet',
  },
  {
    id: 'shop-lot-en-vrac', name: { fr: 'Lot en vrac', en: 'Bulk Lot' }, rarity: 'shop',
    onPickup: [{ op: 'cardReward', rarity: 'rare' }, { op: 'potion' }],
    flavor: { fr: 'Vendu en l’état. Quel état ?', en: 'Sold as seen. Seen by whom?' },
    art: 'A big transparent bag tied with twine, stuffed with jumbled tank parts, paint pots and one golden turret shining in the middle',
  },
  {
    id: 'shop-huile-de-rodage', name: { fr: 'Huile de rodage', en: 'Running-In Oil' }, rarity: 'shop',
    mods: { restHealPct: 15 },
    onPickup: [{ op: 'heal', n: 10 }],
    flavor: { fr: 'Une goutte par essieu, une pour le moral.', en: 'One drop per axle, one for morale.' },
    art: 'A vintage metal oil can with a long curved spout, golden oil pooling around the clean new gears of an open gearbox',
  },
  {
    id: 'shop-bain-decapant', name: { fr: 'Bain décapant', en: 'Stripping Bath' }, rarity: 'shop',
    onPickup: [{ op: 'deck', action: 'transform', n: 2 }],
    flavor: { fr: 'On repart du gris. C’est reposant.', en: 'Back to grey. How restful.' },
    art: 'A glass jar of cloudy blue liquid with a model tank half dipped in it, old paint dissolving away in colored swirls',
  },
  {
    id: 'shop-bombe-de-couleur', name: { fr: 'Bombe de couleur', en: 'Rattle Can' }, rarity: 'shop',
    mods: { upgradedRewardsPct: 30 },
    flavor: { fr: 'Bien agiter. Le modéliste aussi.', en: 'Shake well. The can, too.' },
    art: 'A spray paint can with a plain red cap misting vivid color over grey plastic parts still attached to their sprue frame',
  },
];

// ─── Événements (5) : donnés par events.ts, jamais tirés au hasard dans les butins ────────────────
const events: RelicDef[] = [
  {
    id: 'evt-notice-manquante', name: { fr: 'Page manquante', en: 'Missing Page' }, rarity: 'event',
    hooks: [{ on: 'shuffled', do: [{ op: 'draw', n: 2 }] }],
    flavor: { fr: 'Étape 9. Tout s’explique, mais trop tard.', en: 'Step 9. It all makes sense, far too late.' },
    art: 'A single yellowed instruction page with an exploded turret drawing and arrows, taped back together and pinned to a cork board',
  },
  {
    id: 'evt-figurine-chef', name: { fr: 'Figurine du chef', en: 'Commander Figure' }, rarity: 'event',
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'puissance', n: 1, to: 'self' }, { op: 'status', id: 'calibrage', n: 20, to: 'self' }] }],
    flavor: { fr: 'Le bras levé, personne ne sait vers quoi.', en: 'Arm raised, nobody knows at what.' },
    art: 'A comical round-bellied toy captain with a white moustache, yellow raincoat and sewing thimble for a helmet, popping out of a round brass hatch with a toy telescope',
  },
  {
    id: 'evt-tube-de-colle', name: { fr: 'Tube de colle géant', en: 'Giant Glue Tube' }, rarity: 'event',
    mods: { platingKept: 12 },
    hooks: [{ on: 'combatStart', do: [{ op: 'addCard', card: 'malus-bavure', n: 1, where: 'draw' }] }],
    flavor: { fr: 'Format familial, pour familles nombreuses de fuites.', en: 'Family size, for large families of leaks.' },
    art: 'A gigantic silver glue tube lying across a tiny tank like a fallen log, clear gel oozing out and holding loose plates together',
  },
  {
    id: 'evt-decalque-rare', name: { fr: 'Décalque rare', en: 'Rare Decal' }, rarity: 'event',
    mods: { armor: 10, shopPct: -10 },
    flavor: { fr: 'Posé de travers. Personne n’ose le dire.', en: 'Applied crooked. Nobody dares mention it.' },
    art: 'A shimmering iridescent decal shaped like a leaping fish sliding off its wet paper backing onto a dark turret side',
  },
  {
    id: 'evt-loupe-felee', name: { fr: 'Loupe fêlée', en: 'Cracked Magnifier' }, rarity: 'event',
    mods: { flankPen: 80, pen: -20 },
    flavor: { fr: 'De face, on n’y voit rien. De côté, on voit tout.', en: 'Useless head-on. Flawless sideways.' },
    art: 'A round magnifying glass with a jagged crack across its lens, splitting the enlarged side view of a tank wheel into two shifted images',
  },
];

/** Canons (11) : un parmi trois après les boss des actes I et II. */
const guns: RelicDef[] = [
  {
    id: 'gun-canon-long', name: { fr: 'Canon long', en: 'Long Gun' }, rarity: 'gun',
    mods: { pen: 100 },
    flavor: { fr: 'On a dû ouvrir la fenêtre.', en: 'We had to open the window.' },
    art: 'An absurdly long slender brass gun barrel lying across a green cutting mat between two paint pots, muzzle brake gleaming, tweezers beside it',
  },
  {
    id: 'gun-gros-calibre', name: { fr: 'Gros calibre', en: 'Big Bore' }, rarity: 'gun',
    mods: { pen: 40, dmg: 4 },
    flavor: { fr: 'On y range aussi les pinceaux.', en: 'Also holds the brushes.' },
    art: 'A short and enormously wide gunmetal cannon barrel standing upright on a workbench like a mug, a paintbrush resting inside its mouth',
  },
  {
    id: 'gun-canon-rotatif', name: { fr: 'Canon rotatif', en: 'Rotary Gun' }, rarity: 'gun',
    mods: { pen: 40 },
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'cadence', n: 2, to: 'self' }] }],
    flavor: { fr: 'Tournez manège.', en: 'Round and round it goes.' },
    art: 'A small rotary gun with six thin brass barrels clamped on a wooden stand, a hand crank on its side, tiny pellets in a tray',
  },
  {
    id: 'gun-canon-a-braises', name: { fr: 'Canon à braises', en: 'Ember Gun' }, rarity: 'gun',
    mods: { pen: 40 },
    hooks: [{ on: 'pierce', perTurn: 3, do: [{ op: 'status', id: 'incendie', n: 2, to: 'target' }] }],
    flavor: { fr: 'Ne pas poser sur la nappe.', en: 'Do not leave on the tablecloth.' },
    art: 'A blackened short gun barrel glowing orange from the inside, thin curls of smoke rising, resting on a fireproof ceramic tile',
  },
  {
    id: 'gun-canon-raye', name: { fr: 'Canon rayé', en: 'Rifled Gun' }, rarity: 'gun',
    mods: { pen: 40, breachPct: 5 },
    flavor: { fr: 'De l’intérieur, c’est hypnotique.', en: 'From the inside, it is hypnotic.' },
    art: 'View straight down the inside of a polished gun barrel, deep spiral grooves catching warm lamp light like a golden whirlpool',
  },
  {
    id: 'gun-culasse-automatique', name: { fr: 'Culasse automatique', en: 'Autoloader' }, rarity: 'gun',
    mods: { pen: 40, draw: 1 },
    flavor: { fr: 'Remontage deux fois par semaine.', en: 'Wind twice a week.' },
    art: 'An open clockwork gun breech with small brass gears and a sliding tray pushing a gleaming shell into place, a wound key on top',
  },
  {
    id: 'gun-canon-a-lunette', name: { fr: 'Canon à lunette', en: 'Scoped Gun' }, rarity: 'gun',
    mods: { pen: 40 },
    hooks: [{ on: 'turnStart', do: [{ op: 'status', id: 'visee', n: 40, to: 'self' }] }],
    flavor: { fr: 'On voit très bien ce qu’on va rater.', en: 'You can clearly see what you are about to miss.' },
    art: 'A slim dark gun barrel with a small brass telescope strapped along its top by two rings, resting on a folded velvet cloth',
  },
  {
    id: 'gun-lance-mines', name: { fr: 'Lance-mines', en: 'Mine Thrower' }, rarity: 'gun',
    mods: { pen: 40, mineDmg: 3 },
    hooks: [{ on: 'combatStart', do: [{ op: 'status', id: 'mine', n: 2, to: 'foes' }] }],
    flavor: { fr: 'Distributeur automatique, sans la monnaie.', en: 'A vending machine that gives no change.' },
    art: 'A wide tubular launcher loaded with a stack of small round toy mines like coins in a wrapper, one popping out of the end',
  },
  {
    id: 'gun-canon-courbe', name: { fr: 'Canon courbe', en: 'Curved Gun' }, rarity: 'gun', tank: 'billard',
    mods: { pen: 40, pierceBounces: 1 },
    flavor: { fr: 'Il est sorti du moule comme ça.', en: 'It came out of the mold like that.' },
    art: 'A gun barrel bent in a smooth elegant curve like a horn, lying on green felt beside three glossy steel balls and blue chalk',
  },
  {
    id: 'gun-rampe-de-tourelles', name: { fr: 'Rampe de tourelles', en: 'Turret Rail' }, rarity: 'gun', tank: 'demonteur',
    mods: { pen: 40 },
    hooks: [{ on: 'combatStart', do: [{ op: 'turret', kind: 'gatling' }] }],
    flavor: { fr: 'Fixation universelle, ou presque.', en: 'Universal mount, more or less.' },
    art: 'A long metal rail with three small swiveling bottle-cap turrets mounted in a row, each with a thin multi-barrel gun, screws scattered around',
  },
  {
    id: 'gun-canon-eperon', name: { fr: 'Canon-éperon', en: 'Ram Gun' }, rarity: 'gun', tank: 'rempart',
    mods: { pen: 40, armor: 40 },
    flavor: { fr: 'Si l’obus rate, le reste arrive.', en: 'If the shell misses, the rest is on its way.' },
    art: 'A heavy gun barrel set inside a massive wedge-shaped steel armor collar with thick bolts, standing on a stack of plastic plates',
  },
];

const relics: RelicDef[] = [...starters, ...commons, ...uncommons, ...rares, ...bosses, ...shops, ...events, ...guns];
export default relics;
