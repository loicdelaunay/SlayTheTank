/**
 * Cartes neutres (28) et pannes (12). Contrat : ../types.ts, quotas : docs/SPEC.md § 5.
 * Rappel de durée : une altération que le joueur se pose perd 1 à la fin de son propre tour, donc un
 * Fumigène doit valoir au moins 2 pour couvrir un tour ennemi.
 */
import type { CardDef } from '../types.ts';

// ─── Communes (12, dont 2 coop) ───────────────────────────────────────────────────────────────────
const commons: CardDef[] = [
  {
    id: 'neutral-papier-de-verre', name: { fr: 'Papier de verre', en: 'Sandpaper' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 0, target: 'enemy',
    effects: [{ op: 'tear', n: 20, to: 'target' }],
    up: { effects: [{ op: 'tear', n: 40, to: 'target' }] },
    flavor: { fr: 'Grain 400. Patience non fournie.', en: '400 grit. Patience sold separately.' },
    art: 'A folded square of orange sandpaper scraping a pale scratched patch into a grey plastic armor plate, fine dust piling up along the edge',
  },
  {
    id: 'neutral-tir-de-reglage', name: { fr: 'Tir de réglage', en: 'Ranging Shot' },
    pool: 'neutral', rarity: 'common', type: 'shot', cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 8, pen: 100, onRicochet: [{ op: 'status', id: 'visee', n: 60, to: 'self' }] }],
    up: { effects: [{ op: 'shot', dmg: 10, pen: 120, onRicochet: [{ op: 'status', id: 'visee', n: 80, to: 'self' }] }] },
    flavor: { fr: 'Trop haut. Noté.', en: 'Too high. Noted.' },
    art: 'A small brass shell kicking up a puff of model gravel just short of a cardboard target silhouette, a pencil lying beside the crater',
  },
  {
    id: 'neutral-ruban-cache', name: { fr: 'Ruban de masquage', en: 'Masking Tape' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 6, to: 'self' }, { op: 'handPick', action: 'retain', n: 1 }],
    up: { effects: [{ op: 'plating', n: 9, to: 'self' }, { op: 'handPick', action: 'retain', n: 1 }] },
    flavor: { fr: 'Bords nets, conscience tranquille.', en: 'Clean edges, clean conscience.' },
    art: 'A roll of yellow masking tape unrolled across a miniature tank turret, neat strips pressed tightly over its hatches and edges',
  },
  {
    id: 'neutral-fumee-de-coton', name: { fr: 'Fumée de coton', en: 'Cotton Smoke' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 4, to: 'self' }, { op: 'status', id: 'fumigene', n: 1, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 8, to: 'self' }, { op: 'status', id: 'fumigene', n: 1, to: 'self' }] },
    flavor: { fr: 'De près, c’est du coton. De près, personne ne vise.', en: 'Up close it is cotton. Nobody aims up close.' },
    art: 'Fluffy grey cotton wool pulled into a thick smoke cloud swallowing the front half of a tiny tan plastic tank on a green cutting mat',
  },
  {
    id: 'neutral-rafale-de-billes', name: { fr: 'Rafale de billes', en: 'Pellet Burst' },
    pool: 'neutral', rarity: 'common', type: 'shot', cost: 1, target: 'none',
    effects: [{ op: 'shot', dmg: 3, pen: 80, ammo: 'mg', hits: 4, to: 'randomFoe' }],
    up: { effects: [{ op: 'shot', dmg: 3, pen: 80, ammo: 'mg', hits: 6, to: 'randomFoe' }] },
    flavor: { fr: 'On en retrouvera sous le meuble.', en: 'You will find them under the couch.' },
    art: 'Three shiny steel ball bearings flying in a spread pattern with motion streaks, sparks bouncing off a tilted grey plastic plate',
  },
  {
    id: 'neutral-coup-de-tournevis', name: { fr: 'Coup de tournevis', en: 'Screwdriver Jab' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 0, target: 'enemy',
    effects: [{ op: 'damage', n: 4, to: 'target' }],
    up: { effects: [{ op: 'damage', n: 7, to: 'target' }] },
    flavor: { fr: 'Le blindage ne prévoit pas le tournevis.', en: 'Armor charts never mention screwdrivers.' },
    art: 'A jeweller\'s screwdriver with a red handle wedged into the turret ring of a miniature tank, prying it upward with plastic crumbs flying',
  },
  {
    id: 'neutral-relire-la-notice', name: { fr: 'Relire la notice', en: 'Check the Manual' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 1, target: 'none',
    effects: [{ op: 'draw', n: 3 }, { op: 'handPick', action: 'discard', n: 1 }],
    up: { effects: [{ op: 'draw', n: 4 }, { op: 'handPick', action: 'discard', n: 1 }] },
    flavor: { fr: 'Étape 7 : voir étape 12. Étape 12 : voir étape 7.', en: 'Step 7: see step 12. Step 12: see step 7.' },
    art: 'An unfolded instruction leaflet showing only an exploded diagram of tank parts and arrows, held open on a workbench by two paint pots',
  },
  {
    // Épuise : gratuites et remplacées par leur propre pioche, deux exemplaires se repiocheraient l'un l'autre sans fin.
    id: 'neutral-goutte-d-huile', name: { fr: 'Goutte d’huile', en: 'Drop of Oil' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 0, target: 'none', exhaust: true,
    effects: [{ op: 'status', id: 'visee', n: 40, to: 'self' }, { op: 'draw', n: 1 }],
    up: { effects: [{ op: 'status', id: 'visee', n: 80, to: 'self' }, { op: 'draw', n: 1 }] },
    flavor: { fr: 'La tourelle ne grince plus. Le voisin, si.', en: 'The turret stopped squeaking. The neighbour did not.' },
    art: 'A single amber oil drop falling from a long needle-tipped oiler onto the small brass gears of a model tank turret',
  },
  {
    id: 'neutral-sacs-de-sable', name: { fr: 'Sacs en mastic', en: 'Putty Sandbags' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 1, target: 'none',
    effects: [{ op: 'armor', n: 40, to: 'self', dur: 'turn' }, { op: 'plating', n: 4, to: 'self' }],
    up: { effects: [{ op: 'armor', n: 60, to: 'self', dur: 'turn' }, { op: 'plating', n: 6, to: 'self' }] },
    flavor: { fr: 'Roulés à la main, un par un, un dimanche.', en: 'Rolled by hand, one by one, on a Sunday.' },
    art: 'A row of tiny beige putty sandbags stacked across the front hull of a model tank, one bag still held in steel tweezers',
  },
  {
    id: 'neutral-tir-de-biais', name: { fr: 'Tir de biais', en: 'Slanted Shot' },
    pool: 'neutral', rarity: 'common', type: 'shot', cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 10, pen: 60, mods: { tearOnRicochet: 20, bouncePen: 80 } }],
    up: { effects: [{ op: 'shot', dmg: 13, pen: 60, mods: { tearOnRicochet: 20, bouncePen: 120 } }] },
    flavor: { fr: 'Raté exprès. Enfin, presque.', en: 'Missed on purpose. Almost.' },
    art: 'A red-tipped shell skidding along a steeply sloped grey armor plate at a shallow angle, peeling off a curl of plastic and a line of sparks',
  },
  {
    id: 'neutral-passe-la-colle', name: { fr: 'Passe la colle', en: 'Pass the Glue' },
    pool: 'neutral', rarity: 'common', type: 'maneuver', cost: 1, target: 'ally', coopOnly: true,
    effects: [{ op: 'plating', n: 9, to: 'target' }, { op: 'plating', n: 3, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 12, to: 'target' }, { op: 'plating', n: 4, to: 'self' }] },
    flavor: { fr: 'Il revient toujours sans le bouchon.', en: 'It always comes back without the cap.' },
    art: 'Two small plastic tank crew figures handing over an oversized tube of modelling glue between their two open hatches',
  },
  {
    id: 'neutral-obus-marqueur', name: { fr: 'Obus marqueur', en: 'Marker Shell' },
    pool: 'neutral', rarity: 'common', type: 'shot', cost: 0, target: 'enemy', coopOnly: true,
    effects: [
      { op: 'shot', dmg: 4, pen: 140 },
      { op: 'if', c: { k: 'targetTouchedByAlly' }, then: [{ op: 'draw', n: 1 }] },
    ],
    up: {
      effects: [
        { op: 'shot', dmg: 7, pen: 160 },
        { op: 'if', c: { k: 'targetTouchedByAlly' }, then: [{ op: 'draw', n: 1 }] },
      ],
    },
    flavor: { fr: 'Visez le rose. Non, l’autre rose.', en: 'Aim for the pink. No, the other pink.' },
    art: 'A shell bursting into a bright pink paint splash on the flank of a grey miniature tank, wet drops running down its road wheels',
  },
];

// ─── Peu communes (10, dont 2 coop) ───────────────────────────────────────────────────────────────
const uncommons: CardDef[] = [
  {
    id: 'neutral-voile-aerographe', name: { fr: 'Voile d’aérographe', en: 'Airbrush Haze' },
    pool: 'neutral', rarity: 'uncommon', type: 'maneuver', cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'status', id: 'aveugle', n: 2, to: 'foes' }],
    up: { effects: [{ op: 'status', id: 'aveugle', n: 2, to: 'foes' }, { op: 'draw', n: 2 }] },
    flavor: { fr: 'Fenêtre ouverte, en théorie.', en: 'In a well-ventilated area, in theory.' },
    art: 'A chrome airbrush spraying a fine blue-black mist over the vision slits of three tiny tanks lined up on cardboard',
  },
  {
    id: 'neutral-lame-neuve', name: { fr: 'Lame neuve', en: 'Fresh Blade' },
    pool: 'neutral', rarity: 'uncommon', type: 'maneuver', cost: 1, target: 'enemy',
    effects: [{ op: 'tear', n: 20, to: 'target' }, { op: 'status', id: 'fissure', n: 2, to: 'target' }],
    up: { effects: [{ op: 'tear', n: 40, to: 'target' }, { op: 'status', id: 'fissure', n: 3, to: 'target' }] },
    flavor: { fr: 'Coupe le plastique, et tout le reste.', en: 'Cuts plastic, and everything else.' },
    art: 'A gleaming craft knife blade slicing a long dark crack across a grey plastic hull panel, a thin shaving curling away from the tip',
  },
  {
    id: 'neutral-seche-cheveux', name: { fr: 'Sèche-cheveux', en: 'Hair Dryer' },
    pool: 'neutral', rarity: 'uncommon', type: 'maneuver', cost: 1, target: 'none',
    effects: [{ op: 'status', id: 'incendie', n: 3, to: 'foes' }],
    up: { effects: [{ op: 'status', id: 'incendie', n: 4, to: 'foes' }] },
    flavor: { fr: 'Pour accélérer le séchage. Ou la fin.', en: 'Speeds up the drying. Or the ending.' },
    art: 'A turquoise hair dryer looming over a miniature battlefield, its orange-hot air stream softening and drooping the gun barrels of plastic tanks',
  },
  {
    id: 'neutral-boite-a-rabiot', name: { fr: 'Boîte à rabiot', en: 'Spares Box' },
    pool: 'neutral', rarity: 'uncommon', type: 'maneuver', cost: 0, target: 'none', exhaust: true,
    effects: [{ op: 'pilePick', from: 'discard', n: 1 }],
    up: { effects: [{ op: 'pilePick', from: 'discard', n: 2 }] },
    flavor: { fr: '« Ça peut servir. » Pour une fois, oui.', en: '“Might come in handy.” For once, it did.' },
    art: 'An old metal biscuit tin overflowing with leftover plastic tank wheels, hatches and tiny shovels, a hand of tweezers digging inside',
  },
  {
    id: 'neutral-vider-le-pot', name: { fr: 'Vider le pot', en: 'Empty the Pot' },
    pool: 'neutral', rarity: 'uncommon', type: 'shot', cost: 'X', target: 'enemy',
    effects: [{ op: 'shot', dmg: 9, pen: 120, hits: { per: 1, of: 'x' } }],
    up: { effects: [{ op: 'shot', dmg: 11, pen: 140, hits: { per: 1, of: 'x' } }] },
    flavor: { fr: 'Il en restait plus que prévu.', en: 'There was more left than expected.' },
    art: 'An upturned yellow paint pot launching a stream of thick paint blobs shaped like cannon shells toward a sloped armor plate',
  },
  {
    id: 'neutral-carnet-d-angles', name: { fr: 'Carnet d’angles', en: 'Angle Notebook' },
    pool: 'neutral', rarity: 'uncommon', type: 'system', cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'deflect', do: [{ op: 'status', id: 'visee', n: 40, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'deflect', do: [{ op: 'status', id: 'visee', n: 60, to: 'self' }] } }] },
    flavor: { fr: 'Chaque bosse est une leçon de géométrie.', en: 'Every dent is a geometry lesson.' },
    art: 'An open pocket notebook filled with pencil sketches of bouncing shell trajectories, a clear plastic protractor resting on the page',
  },
  {
    id: 'neutral-fil-de-laiton', name: { fr: 'Fil de laiton', en: 'Brass Wire' },
    pool: 'neutral', rarity: 'uncommon', type: 'system', cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'pierce', perTurn: 2, do: [{ op: 'plating', n: 3, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'pierce', perTurn: 3, do: [{ op: 'plating', n: 3, to: 'self' }] } }] },
    flavor: { fr: 'Percer là-bas, recoudre ici.', en: 'Punch holes there, stitch them here.' },
    art: 'A coil of shiny brass wire being woven by fine pliers into a protective mesh screen along the side of a model tank',
  },
  {
    id: 'neutral-fond-de-tiroir', name: { fr: 'Fond de tiroir', en: 'Bottom Drawer' },
    pool: 'neutral', rarity: 'uncommon', type: 'maneuver', cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'discover', pool: 'neutral', free: true }],
    up: { cost: 0 },
    flavor: { fr: 'Trois idées, dont une sèche.', en: 'Three ideas, one of them dried out.' },
    art: 'A half-open wooden workshop drawer seen from above, cluttered with odd kit parts, a dried brush and one glowing brass shell',
  },
  {
    id: 'neutral-prise-en-tenaille', name: { fr: 'Prise en tenaille', en: 'Pincer Attack' },
    pool: 'neutral', rarity: 'uncommon', type: 'shot', cost: 1, target: 'enemy', coopOnly: true,
    effects: [
      { op: 'shot', dmg: 8, pen: 100 },
      { op: 'if', c: { k: 'targetTouchedByAlly' }, then: [{ op: 'shot', dmg: 8, pen: 100 }] },
    ],
    up: {
      effects: [
        { op: 'shot', dmg: 10, pen: 120 },
        { op: 'if', c: { k: 'targetTouchedByAlly' }, then: [{ op: 'shot', dmg: 10, pen: 120 }] },
      ],
    },
    flavor: { fr: 'La tenaille, c’est toi et l’autre.', en: 'You are one jaw. Find the other.' },
    art: 'A pair of steel pliers with a small toy tank riding on each jaw, both closing in on a lone rust-red plastic tank',
  },
  {
    id: 'neutral-pot-partage', name: { fr: 'Pot partagé', en: 'Shared Paint Pot' },
    pool: 'neutral', rarity: 'uncommon', type: 'maneuver', cost: 0, target: 'ally', coopOnly: true, exhaust: true,
    effects: [{ op: 'energy', n: 1, to: 'target' }, { op: 'draw', n: 1, to: 'target' }],
    up: { effects: [{ op: 'energy', n: 1, to: 'target' }, { op: 'draw', n: 2, to: 'target' }] },
    flavor: { fr: 'Rends-le avec de la peinture dedans.', en: 'Kindly return it with paint inside.' },
    art: 'One open pot of golden yellow paint with two different brushes dipped in it from opposite sides, drips meeting on the rim',
  },
];

// ─── Rares (6, dont 2 coop) ───────────────────────────────────────────────────────────────────────
const rares: CardDef[] = [
  {
    id: 'neutral-main-sure', name: { fr: 'Main sûre', en: 'Steady Hand' },
    pool: 'neutral', rarity: 'rare', type: 'shot', cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 24, pen: 200, mods: { force: 'pierce' } }],
    up: { effects: [{ op: 'shot', dmg: 32, pen: 200, mods: { force: 'pierce' } }] },
    flavor: { fr: 'Respiration bloquée. Café interdit.', en: 'Breath held. Coffee banned.' },
    art: 'A shell suspended between steel tweezers aligned perfectly with a single clean round hole drilled through a thick grey armor plate',
  },
  {
    id: 'neutral-sous-couche', name: { fr: 'Sous-couche intégrale', en: 'Full Primer Coat' },
    pool: 'neutral', rarity: 'rare', type: 'system', cost: 2, target: 'none',
    effects: [{ op: 'armor', n: 40, to: 'self', dur: 'combat' }, { op: 'mod', mods: { wear: -20 } }],
    up: { effects: [{ op: 'armor', n: 60, to: 'self', dur: 'combat' }, { op: 'mod', mods: { wear: -20 } }] },
    flavor: { fr: 'Ce qu’on ne voit pas tient le reste.', en: 'The part nobody sees holds the rest.' },
    art: 'A complete model tank evenly coated in smooth matte grey primer, standing on a cork stand with a primer spray can behind it',
  },
  {
    id: 'neutral-theoreme-du-rebond', name: { fr: 'Théorème du rebond', en: 'Bounce Theorem' },
    pool: 'neutral', rarity: 'rare', type: 'system', cost: 1, target: 'none',
    effects: [{ op: 'mod', mods: { bounces: 1, bouncePen: 40 } }],
    up: { effects: [{ op: 'mod', mods: { bounces: 1, bouncePen: 60, bounceDmg: 3 } }] },
    flavor: { fr: 'Démonstration laissée à la cible.', en: 'Proof left as an exercise for the target.' },
    art: 'A shell zigzagging between three upright rulers on a cutting mat, its glowing dashed path tracing perfect angles from one to the next',
  },
  {
    id: 'neutral-moulage-en-resine', name: { fr: 'Moulage en résine', en: 'Resin Cast' },
    pool: 'neutral', rarity: 'rare', type: 'maneuver', cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'handPick', action: 'copy', n: 1 }],
    up: { cost: 0 },
    flavor: { fr: 'L’original jure qu’il est l’original.', en: 'The original swears it is the original.' },
    art: 'A blue silicone mould peeled open to reveal a perfect cream resin copy of a tank turret beside the grey original',
  },
  {
    id: 'neutral-etabli-commun', name: { fr: 'Établi commun', en: 'Shared Workbench' },
    pool: 'neutral', rarity: 'rare', type: 'system', cost: 2, target: 'none', coopOnly: true,
    effects: [{ op: 'power', hook: { on: 'turnStart', do: [{ op: 'draw', n: 1, to: 'team' }] } }],
    up: { cost: 1 },
    flavor: { fr: 'Le bazar de chacun fait la réserve de tous.', en: 'One tank’s clutter, everyone’s stockpile.' },
    art: 'A long wooden workbench under a warm lamp with four half-built tanks of different colors parked side by side among shared tools',
  },
  {
    id: 'neutral-angle-mort', name: { fr: 'Angle mort', en: 'Blind Spot' },
    pool: 'neutral', rarity: 'rare', type: 'system', cost: 1, target: 'none', coopOnly: true,
    effects: [{ op: 'power', hook: { on: 'crossfire', perTurn: 1, do: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'crossfire', perTurn: 2, do: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }] } }] },
    flavor: { fr: 'Il te regardait, toi. Grave erreur.', en: 'It was watching you. Fatal mistake.' },
    art: 'A hulking grey toy tank staring ahead under a lamp while a small tan tank creeps out of the dark shadow right behind it',
  },
];

// ─── Pannes et cartes d'état (12) ─────────────────────────────────────────────────────────────────
// Les cinq premières sont les seules que les ennemis ajoutent (Rouille vient aussi de la difficulté 9).
const malus: CardDef[] = [
  {
    id: 'malus-rouille', name: { fr: 'Rouille', en: 'Rust' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [], ethereal: true,
    inHand: [{ on: 'turnEnd', do: [{ op: 'armor', n: -20, to: 'self', dur: 'combat' }] }],
    flavor: { fr: 'Sur du plastique. Il fallait le faire.', en: 'On plastic. That takes talent.' },
    art: 'An orange-brown rust bloom eating through a small armor plate, flakes crumbling off its edge onto a dark workbench',
  },
  {
    id: 'malus-bavure', name: { fr: 'Bavure de colle', en: 'Glue Drip' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 1, target: 'none', effects: [{ op: 'draw', n: 1 }], exhaust: true,
    flavor: { fr: 'Elle sèche partout sauf où il faut.', en: 'It dries everywhere except where it should.' },
    art: 'A thick shiny string of transparent glue dripping from a tank hatch and gumming two road wheels together',
  },
  {
    id: 'malus-eclat', name: { fr: 'Éclat de peinture', en: 'Paint Chip' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 0, target: 'none', effects: [{ op: 'loseHp', n: 1, to: 'self' }], exhaust: true,
    flavor: { fr: 'Petit, pointu, sous l’ongle.', en: 'Small, sharp, under the fingernail.' },
    art: 'A sharp jagged flake of blue paint popping off a scuffed plastic surface, bare grey material exposed underneath',
  },
  {
    id: 'malus-surchauffe', name: { fr: 'Surchauffe', en: 'Overheating' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [],
    inHand: [{ on: 'turnEnd', do: [{ op: 'status', id: 'incendie', n: 2, to: 'self' }] }],
    flavor: { fr: 'Ça sent le plastique chaud.', en: 'Something smells like warm plastic.' },
    art: 'A model tank engine deck glowing dull red, its plastic grille sagging and bubbling while a thin wisp of dark smoke rises',
  },
  {
    id: 'malus-enrayage', name: { fr: 'Culasse coincée', en: 'Stuck Breech' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 1, target: 'none', effects: [], exhaust: true,
    inHand: [{ on: 'cardPlayed', if: { k: 'cardType', is: 'shot' }, perTurn: 1, do: [{ op: 'status', id: 'enraye', n: 1, to: 'self' }] }],
    flavor: { fr: 'Un coup de brosse, et on en reparle.', en: 'Give it a scrub, then we will talk.' },
    art: 'A brass shell jammed sideways in the open breech of a miniature cannon, its casing dented and wedged against the metal block',
  },
  {
    id: 'malus-soudure-froide', name: { fr: 'Soudure froide', en: 'Cold Solder' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [],
    inHand: [{ on: 'turnEnd', do: [{ op: 'status', id: 'dessoude', n: 2, to: 'self' }] }],
    flavor: { fr: 'Ça tient. Tant qu’on ne regarde pas.', en: 'It holds. As long as nobody looks.' },
    art: 'A dull lumpy solder blob cracking apart between two small brass brackets, leaving a visible gap and loose grey crumbs',
  },
  {
    id: 'malus-piece-manquante', name: { fr: 'Pièce manquante', en: 'Missing Part' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [], innate: true,
    flavor: { fr: 'La 14B. Toujours la 14B.', en: '14B. It is always 14B.' },
    art: 'A plastic model sprue frame with one conspicuously empty slot where a part has been snapped out, only two broken stubs remaining',
  },
  {
    id: 'malus-peinture-cloquee', name: { fr: 'Peinture cloquée', en: 'Blistered Paint' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [],
    inHand: [{ on: 'turnEnd', do: [{ op: 'addCard', card: 'malus-eclat', where: 'discard' }] }],
    flavor: { fr: 'Ne pas toucher. Trop tard.', en: 'Do not touch. Too late.' },
    art: 'Ugly round blisters swelling under a coat of olive paint on a turret side, one bubble burst open with curled edges',
  },
  {
    id: 'malus-notice-dechiree', name: { fr: 'Notice déchirée', en: 'Torn Manual' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [],
    inHand: [{ on: 'cardPlayed', if: { k: 'cardCost', lte: 0 }, do: [{ op: 'loseHp', n: 1, to: 'self' }] }],
    flavor: { fr: 'Il manque la page « attention ».', en: 'The “warning” page is gone.' },
    art: 'A paper instruction sheet ripped in half across an exploded tank drawing, the two pieces curling apart on a stained workbench',
  },
  {
    id: 'malus-fissure-cachee', name: { fr: 'Fissure cachée', en: 'Hairline Crack' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [], ethereal: true,
    inHand: [{ on: 'turnEnd', do: [{ op: 'status', id: 'fissure', n: 2, to: 'self' }] }],
    flavor: { fr: 'Sous la peinture, tout va bien. Dit la peinture.', en: 'All is well under the paint, says the paint.' },
    art: 'A hair-thin crack running across a freshly painted green hull, revealed by a bright slanted beam from a small torch',
  },
  {
    id: 'malus-antenne-tordue', name: { fr: 'Antenne tordue', en: 'Bent Antenna' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [],
    inHand: [{ on: 'turnStart', do: [{ op: 'status', id: 'aveugle', n: 1, to: 'self' }] }],
    flavor: { fr: 'Reçu un sur cinq.', en: 'Reading you one by five.' },
    art: 'A thin wire antenna bent into a sad crooked zigzag on top of a small tan turret, its tip drooping over the hatch',
  },
  {
    id: 'malus-rivet-branlant', name: { fr: 'Rivet branlant', en: 'Loose Rivet' },
    pool: 'malus', rarity: 'special', type: 'malus', cost: 'unplayable', target: 'none', effects: [], retain: true,
    inHand: [{ on: 'pierced', perTurn: 3, do: [{ op: 'loseHp', n: 1, to: 'self' }] }],
    flavor: { fr: 'Il tient à toi, lui, au moins.', en: 'At least something is attached to you.' },
    art: 'One oversized round rivet popping halfway out of a riveted steel-grey plate, wobbling above its empty dark hole',
  },
];

const cards: CardDef[] = [...commons, ...uncommons, ...rares, ...malus];
export default cards;
