/**
 * Les 42 ennemis : 14 par acte (9 normaux ou unités invoquées, 3 élites, 2 boss). Chiffres : SPEC § 5.
 *
 * À savoir pour régler une durée : les altérations négatives du joueur perdent 1 à la fin de SON tour, donc avant le tour
 * ennemi suivant. Fissuré ou Déchenillé posé par un ennemi vaut au moins 2 pour servir au tour d'après (la première
 * charge ne profite qu'aux ennemis placés à sa droite). Fumigène fait exception : il perd 1 au début du tour ennemi,
 * après avoir servi. 1 Fumigène qu'un ennemi se donne couvre donc tout le prochain tour des joueurs.
 */
import type { AiDef, Effect, EnemyDef, IntentKind, L10n, MoveDef, StatusId, To, Val } from '../types.ts';

/** Texte FR/EN : apostrophes courbes et espaces insécables ajoutées ici pour garder une source facile à relire. */
const t = (fr: string, en: string): L10n => ({
  fr: fr.replaceAll("'", '’').replace(/ ([!?;:»])/g, '\u00A0$1').replaceAll('« ', '«\u00A0'),
  en: en.replaceAll("'", '’'),
});

type Shot = Extract<Effect, { op: 'shot' }>;
const shot = (dmg: Val, pen: Val, hits: Val = 1, extra: Partial<Omit<Shot, 'op' | 'dmg' | 'pen' | 'hits'>> = {}): Effect =>
  ({ op: 'shot', dmg, pen, ...(hits === 1 ? {} : { hits }), ...extra });
const plating = (n: Val, to: To = 'self'): Effect => ({ op: 'plating', n, to });
const armor = (n: Val, dur: 'turn' | 'combat' = 'combat', to: To = 'self'): Effect => ({ op: 'armor', n, to, dur });
const status = (id: StatusId, n: number, to: To): Effect => ({ op: 'status', id, n, to });
const tear = (n: number): Effect => ({ op: 'tear', n, to: 'target' });
type Malus = 'rouille' | 'bavure' | 'eclat' | 'surchauffe' | 'enrayage';
const malus = (kind: Malus, n = 1, where: 'draw' | 'discard' = 'discard', to: 'target' | 'foes' = 'target'): Effect =>
  ({ op: 'addCard', card: `malus-${kind}`, n, where, to });
const move = (id: string, name: L10n, intent: IntentKind, ...effects: Effect[]): MoveDef => ({ id, name, intent, effects });
const cycle = (...seq: string[]): AiDef => ({ kind: 'cycle', seq });

// ─── Acte I : L'Établi ────────────────────────────────────────────────────────────────────────────
const act1: EnemyDef[] = [
  {
    // La cible rêvée des ricochets : léger, fragile, agaçant.
    id: 'moustique', name: t('Moustique', 'Mosquito'), act: 1, tier: 'normal', hp: [25, 28], armor: 60,
    moves: [
      move('piqure', t('Piqûre', 'Sting'), 'attack', shot(10, 100)),
      move('rafale', t('Rafale agaçante', 'Nagging Burst'), 'attack', shot(8, 80, 2)),
      move('zigzag', t('Zigzag', 'Zigzag'), 'buff', status('fumigene', 1, 'self'), status('visee', 40, 'self')),
    ],
    ai: { kind: 'random', first: 'piqure', moves: [{ move: 'piqure', w: 3, maxRow: 2 }, { move: 'rafale', w: 3, maxRow: 2 }, { move: 'zigzag', w: 2, maxRow: 1 }] },
    look: { size: 's', hull: 'light', turret: 'dome', gun: 'short', paint: '#c4553c', accent: '#e9c9a0', camo: 'none', extras: ['antenna'] },
    art: 'a tiny brick-red plastic model tank with a stubby turret, chunky caterpillar tracks wrapped around oversized road wheels and a wobbly wire antenna, skidding across a green cutting mat',
  },
  {
    // Blindage 9 : on l'use, ou on s'en sert de mur pour toucher son voisin.
    id: 'forteresse', name: t('Forteresse', 'Fortress'), act: 1, tier: 'normal', hp: [46, 51], armor: 160,
    moves: [
      move('semonce', t('Semonce', 'Warning Shot'), 'attack', shot(15, 140)),
      move('colmater', t('Colmater les joints', 'Fill the Seams'), 'defend', plating(10)),
      move('bordee', t('Bordée', 'Broadside'), 'attack', shot(18, 140)),
    ],
    ai: cycle('semonce', 'colmater', 'bordee'),
    look: { size: 'l', hull: 'sloped', turret: 'tower', gun: 'long', paint: '#75818c', accent: '#b9c2c9', camo: 'stripes', extras: ['antenna', 'skirts'] },
    art: 'a massive gray-blue plastic model tank with a tall riveted tower turret and pale painted stripes, looming over gravel on a hobby workbench',
  },
  {
    // La colle sur les chenilles expose ton Flanc à tous ceux qui tirent après lui.
    id: 'englueur', name: t('Englueur', 'Glue Spreader'), act: 1, tier: 'normal', hp: [31, 36], armor: 80,
    moves: [
      move('flaque', t('Flaque de colle', 'Glue Puddle'), 'debuff', status('dechenille', 2, 'target'), plating(6)),
      move('jet', t('Jet poisseux', 'Sticky Squirt'), 'attackDebuff', shot(9, 80), status('enraye', 1, 'target')),
      move('giclee', t('Grosse giclée', 'Big Squirt'), 'attack', shot(14, 80)),
    ],
    ai: cycle('flaque', 'giclee', 'jet'),
    look: { size: 'm', hull: 'cart', turret: 'silo', gun: 'mortar', paint: '#d8b04a', accent: '#f3ead2', camo: 'none', extras: ['putty'] },
    art: 'a small wheeled model vehicle carrying an upright squeezed glue tube as a turret, amber drops and shiny strings of glue dripping from its nozzle',
  },
  {
    // Elle ne fait pas très mal tout de suite : elle ponce ton blindage pour les autres.
    id: 'ponceuse', name: t('Ponceuse', 'Sander'), act: 1, tier: 'normal', hp: [34, 39], armor: 90,
    moves: [
      move('decapage', t('Décapage', 'Paint Stripping'), 'attackDebuff', tear(20), shot(11, 80)),
      move('gros-grain', t('Gros grain', 'Coarse Grit'), 'attack', shot(9, 80, 2)),
      move('depoussierage', t('Dépoussiérage', 'Dust Off'), 'defend', plating(8), status('puissance', 1, 'self')),
    ],
    ai: cycle('decapage', 'gros-grain', 'depoussierage'),
    look: { size: 'm', hull: 'boxy', turret: 'none', gun: 'drill', paint: '#3f8f8a', accent: '#d9a066', camo: 'bare', extras: ['tools'] },
    art: 'a squat teal model tank without turret, a spinning sandpaper disc mounted on its nose, throwing pale plastic dust over scratched gray parts',
  },
  {
    // Rythme : intouchable sous sa capsule, nue juste avant son gros tir.
    id: 'capsule', name: t('Capsule', 'Bottle Cap'), act: 1, tier: 'normal', hp: [30, 36], armor: 40,
    moves: [
      move('rentrer', t('Rentrer la tête', 'Duck Under'), 'defend', armor(120, 'turn'), plating(5)),
      move('regard-en-coin', t('Regard en coin', 'Side Glance'), 'attackDefend', shot(10, 100), armor(60, 'turn')),
      move('sortie', t('Sortie franche', 'Pop Out'), 'attack', shot(17, 120)),
    ],
    ai: cycle('rentrer', 'regard-en-coin', 'sortie'),
    look: { size: 's', hull: 'bunker', turret: 'dome', gun: 'short', paint: '#2f6db0', accent: '#d7dde2', camo: 'bare' },
    art: 'a shy little model tank hiding under a crimped blue metal bottle cap like a hermit crab, only a short gun barrel and tracks sticking out',
  },
  {
    // Trois tours pour l'éteindre. Sinon il explose, et ses voisins trinquent aussi.
    id: 'petard', name: t('Pétard', 'Firecracker'), act: 1, tier: 'normal', hp: [17, 21], armor: 40,
    moves: [
      move('meche', t('Mèche allumée', 'Lit Fuse'), 'buff', status('puissance', 2, 'self')),
      move('crepitement', t('Crépitement', 'Crackle'), 'attack', shot(6, 80)),
      move('boum', t('Boum', 'Boom'), 'attack', shot(20, 140), { op: 'damage', n: 12, to: 'allies' }, { op: 'loseHp', n: 99, to: 'self' }),
    ],
    ai: cycle('meche', 'crepitement', 'boum'),
    look: { size: 's', hull: 'cart', turret: 'none', gun: 'rockets', paint: '#d23b2f', accent: '#f0c23b', camo: 'stripes' },
    art: 'a fat red paper firecracker strapped with brass wire onto a tiny four-wheeled model chassis, its short fuse sparkling brightly in the dark',
  },
  {
    // Presque inoffensif seul. À sa gauche ou à sa droite, tout le monde tire mieux.
    id: 'guetteur', name: t('Guetteur', 'Spotter'), act: 1, tier: 'normal', hp: [22, 26], armor: 40,
    moves: [
      move('reperage', t('Repérage', 'Spotting'), 'debuff', status('fissure', 2, 'target')),
      move('consignes', t('Consignes de tir', 'Firing Orders'), 'buff', status('puissance', 1, 'allies'), status('visee', 40, 'allies')),
      move('sifflet', t('Coup de sifflet', 'Whistle Blast'), 'attack', shot(9, 80)),
    ],
    ai: cycle('reperage', 'consignes', 'sifflet'),
    look: { size: 'm', hull: 'halftrack', turret: 'dish', gun: 'short', paint: '#8a8f4e', accent: '#d8c790', camo: 'blotch', extras: ['antenna', 'lights'] },
    art: 'an olive model halftrack with a round metal dish and a pair of tiny brass binoculars on a post, peeking from behind a stack of paint jars',
  },
  {
    // Le feu ignore blindage et Renfort : contre lui, la meilleure défense est d'aller vite.
    id: 'briquet', name: t('Briquet', 'Lighter'), act: 1, tier: 'normal', hp: [36, 41], armor: 80,
    moves: [
      move('flammeche', t('Flammèche', 'Flicker'), 'attackDebuff', shot(8, 100), status('incendie', 2, 'target')),
      move('tison', t('Tison', 'Ember'), 'attack', shot(14, 100)),
      move('coup-de-chaud', t('Coup de chaud', 'Heat Wave'), 'debuff', status('incendie', 3, 'target'), malus('surchauffe')),
    ],
    ai: cycle('flammeche', 'tison', 'coup-de-chaud'),
    look: { size: 'm', hull: 'long', turret: 'cone', gun: 'flame', paint: '#b0762c', accent: '#3b3a38', camo: 'bare', extras: ['jerrycans'] },
    art: 'a long low model tank built around a brass pocket lighter, conical nozzle turret, a small orange flame licking out and softening nearby plastic',
  },
  {
    // Unité invoquée, aussi rencontrée en grappe dans les premiers combats.
    id: 'rebut', name: t('Rebut', 'Miscast'), act: 1, tier: 'minion', hp: [16, 19], armor: 30,
    moves: [
      move('tir-tordu', t('Tir tordu', 'Crooked Shot'), 'attack', shot(8, 80)),
      move('ebarbure', t('Ébarbure', 'Flash Trim'), 'attackDebuff', shot(7, 60), malus('bavure')),
    ],
    ai: { kind: 'random', first: 'tir-tordu', moves: [{ move: 'tir-tordu', w: 3, maxRow: 3 }, { move: 'ebarbure', w: 1, maxRow: 1 }] },
    look: { size: 's', hull: 'light', turret: 'none', gun: 'short', paint: '#9fa5a8', accent: '#c9cdd0', camo: 'primer', extras: ['sprue'] },
    art: 'a lopsided unpainted gray plastic mini tank with molding flaws, a bent barrel and bits of sprue frame still attached to its hull',
  },
  {
    // Les ricochets font monter la pression : ici, percer proprement vaut mieux qu'user.
    id: 'compresseur', name: t('Compresseur', 'Compressor'), act: 1, tier: 'elite', hp: [110, 121], armor: 100,
    hooks: [{ on: 'deflect', perTurn: 3, do: [status('puissance', 1, 'self')] }],
    moves: [
      move('souffle', t("Souffle d'air", 'Air Blast'), 'attack', shot(12, 100, 2)),
      move('mise-en-pression', t('Mise en pression', 'Pressure Up'), 'attackDefend', shot(13, 100), plating(10), status('puissance', 1, 'self')),
      move('purge', t('Purge', 'Purge'), 'attackDebuff', shot(24, 120), status('aveugle', 1, 'target')),
    ],
    ai: cycle('souffle', 'mise-en-pression', 'purge'),
    look: { size: 'l', hull: 'boxy', turret: 'silo', gun: 'autocannon', paint: '#c9822b', accent: '#2c3e50', camo: 'none', extras: ['tools', 'chimney'] },
    art: 'an orange airbrush compressor turned into a model tank, round pressure tank as turret, trembling gauge needle, braided hose and hissing white paint mist',
  },
  {
    // Grue et chef de chantier : il renouvelle sa main-d'œuvre et s'énerve quand on la casse.
    id: 'contremaitre', name: t('Contremaître', 'Foreman'), act: 1, tier: 'elite', hp: [102, 112], armor: 90,
    hooks: [{ on: 'allyDown', do: [status('puissance', 2, 'self')] }],
    moves: [
      move('au-boulot', t('Au boulot !', 'Back to Work!'), 'buff', status('puissance', 1, 'allies'), plating(6, 'team')),
      move('crochet', t('Coup de crochet', 'Hook Swing'), 'attack', shot(15, 120)),
      move('nouvelle-grappe', t('Nouvelle grappe', 'Fresh Sprue'), 'summon', { op: 'summon', enemy: 'rebut', n: 1 }),
      move('chute-de-charge', t('Chute de charge', 'Dropped Load'), 'attack', shot(10, 120, 2)),
    ],
    ai: cycle('au-boulot', 'crochet', 'nouvelle-grappe', 'chute-de-charge'),
    look: { size: 'l', hull: 'halftrack', turret: 'crane', gun: 'claw', paint: '#e0a526', accent: '#2f2f2f', camo: 'stripes', extras: ['tools', 'lights'] },
    art: 'a yellow model crane halftrack with a brass hook, lifting a gray plastic sprue frame full of tiny unpainted tank parts above the workbench',
  },
  {
    // Chaque obus qui perce pique son tireur : peu de gros coups plutôt que beaucoup de petits.
    id: 'herisson', name: t('Hérisson', 'Hedgehog'), act: 1, tier: 'elite', hp: [94, 101], armor: 90,
    startStatuses: { reactif: 2 },
    moves: [
      move('charge', t('Charge hérissée', 'Bristling Charge'), 'attack', shot(15, 120)),
      move('cure-dents', t('Volée de cure-dents', 'Toothpick Volley'), 'attack', shot(8, 100, 2)),
      move('en-boule', t('En boule', 'Curl Up'), 'defend', armor(80, 'turn'), plating(8), status('reactif', 1, 'self')),
    ],
    ai: cycle('charge', 'cure-dents', 'en-boule'),
    look: { size: 'l', hull: 'sloped', turret: 'dome', gun: 'mortar', paint: '#7a5a3a', accent: '#e8d3a4', camo: 'splinter', extras: ['spikes'] },
    art: 'a rounded brown model tank bristling with dozens of wooden toothpicks glued into its hull like quills, curled defensively on a wooden table',
  },
  {
    // Boss : on lit le gros coup un tour à l'avance. Sous la moitié, le moule se referme et la cadence monte.
    id: 'presse', name: t('Presse à injecter', 'Injection Press'), act: 1, tier: 'boss', hp: [213, 224], armor: 120,
    moves: [
      move('prechauffe', t('Préchauffe', 'Preheat'), 'attackDefend', shot(6, 100), plating(10), status('visee', 40, 'self')),
      move('coup-de-presse', t('Coup de presse', 'Press Stroke'), 'attack', shot(20, 140)),
      move('demoulage', t('Démoulage', 'Demolding'), 'summon', { op: 'summon', enemy: 'rebut', n: 1 }),
      move('ejection', t('Éjection', 'Ejection'), 'attackDebuff', shot(5, 100, 2), malus('bavure')),
      move('surpression', t('Surpression', 'Overpressure'), 'buff', status('puissance', 2, 'self'), status('visee', 40, 'self'), plating(10)),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('ejection', 'prechauffe', 'coup-de-presse', 'demoulage') },
        { belowPct: 50, ai: cycle('surpression', 'coup-de-presse', 'ejection'), onEnter: [armor(60), plating(16)] },
      ],
    },
    look: { size: 'xl', hull: 'bunker', turret: 'tower', gun: 'huge', paint: '#4a6b57', accent: '#d94b2b', camo: 'none', extras: ['chimney', 'lights'] },
    art: 'a towering green injection molding press rolling on tracks, glowing orange molten plastic between its steel jaws, stamping out rows of gray miniature hulls',
  },
  {
    // Boss : il arrache ton blindage. Sous la moitié, son pas de vis casse : plus fragile, bien plus violent.
    id: 'etau', name: t("L'Étau", 'The Vise'), act: 1, tier: 'boss', hp: [240, 252], armor: 120,
    moves: [
      move('serrer', t('Serrer', 'Tighten'), 'attackDebuff', shot(7, 100), tear(20), status('dechenille', 2, 'target')),
      move('mordre', t('Mordre', 'Bite Down'), 'attack', shot(17, 120)),
      move('tour-de-vis', t('Tour de vis', 'Turn of the Screw'), 'attackDefend', shot(5, 100), plating(12), status('puissance', 2, 'self')),
      move('broyer', t('Broyer', 'Crush'), 'attack', shot(8, 120, 2)),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('serrer', 'mordre', 'tour-de-vis') },
        { belowPct: 50, ai: cycle('broyer', 'serrer', 'mordre'), onEnter: [armor(-80), status('puissance', 2, 'self')] },
      ],
    },
    look: { size: 'xl', hull: 'boxy', turret: 'casemate', gun: 'claw', paint: '#35506e', accent: '#aeb6bd', camo: 'rust', extras: ['tools', 'spikes'] },
    art: 'a colossal blue cast-iron bench vise crawling on model tracks, serrated steel jaws gripping a crumpled plastic turret, long threaded screw gleaming with oil',
  },
];

// ─── Acte II : Le Grenier ─────────────────────────────────────────────────────────────────────────
const act2: EnemyDef[] = [
  {
    id: 'mite', name: t('Mite', 'Moth'), act: 2, tier: 'minion', hp: [82, 93], armor: 100,
    moves: [
      move('nuee', t('Nuée', 'Flutter Swarm'), 'attack', shot(8, 130, 2)),
      move('grignoter', t('Grignoter', 'Nibble'), 'attackDebuff', shot(14, 150), status('dessoude', 1, 'target')),
      move('poudre', t("Poudre d'ailes", 'Wing Dust'), 'buff', status('fumigene', 1, 'team')),
    ],
    ai: { kind: 'random', first: 'nuee', moves: [{ move: 'nuee', w: 3, maxRow: 2 }, { move: 'grignoter', w: 3, maxRow: 2 }, { move: 'poudre', w: 2, maxRow: 1 }] },
    look: { size: 's', hull: 'legs', turret: 'none', gun: 'autocannon', paint: '#b7a583', accent: '#6e5a44', camo: 'blotch' },
    art: 'a mechanical moth made of kit parts, felt wings with worn holes, thin brass legs and a tiny barrel, fluttering in a dusty attic sunbeam',
  },
  {
    // Deux tours de manivelle, puis la surprise. Le compte à rebours est public.
    id: 'boite-a-diable', name: t('Boîte à diable', 'Jack-in-the-Box'), act: 2, tier: 'normal', hp: [125, 142], armor: 150,
    moves: [
      move('manivelle', t('Manivelle', 'Crank'), 'attackDefend', shot(12, 150), plating(10)),
      move('ritournelle', t('Ritournelle', 'Jingle'), 'buff', status('puissance', 3, 'self'), status('visee', 40, 'self')),
      move('surprise', t('Surprise !', 'Surprise!'), 'attackDebuff', shot(23, 170), status('fissure', 2, 'target')),
    ],
    ai: cycle('manivelle', 'ritournelle', 'surprise'),
    look: { size: 'm', hull: 'cart', turret: 'box', gun: 'huge', paint: '#7d3c98', accent: '#f2c230', camo: 'splinter', extras: ['lights'] },
    art: 'a purple and yellow tin jack-in-the-box on model wheels, lid flung open, a huge gun barrel springing out on a coiled wire',
  },
  {
    // Il prend de l'élan à chaque coup : à arrêter tôt.
    id: 'locotracteur', name: t('Locotracteur', 'Shunter'), act: 2, tier: 'normal', hp: [163, 184], armor: 180,
    moves: [
      move('tampon', t('Coup de tampon', 'Buffer Bump'), 'attack', shot(15, 150), status('puissance', 2, 'self')),
      move('plein-charbon', t('Plein charbon', 'Full Coal'), 'attack', shot(10, 150, 2), status('puissance', 2, 'self')),
      move('coup-de-vapeur', t('Coup de vapeur', 'Steam Whistle'), 'attackDefend', shot(10, 150), plating(14), status('puissance', 2, 'self')),
    ],
    ai: cycle('tampon', 'plein-charbon', 'coup-de-vapeur'),
    look: { size: 'l', hull: 'train', turret: 'box', gun: 'short', paint: '#2f6b4f', accent: '#c0392b', camo: 'none', extras: ['chimney', 'plow'] },
    art: 'a green toy shunting engine with armored model plates and a short cannon, red buffers forward, cotton-wool smoke puffing from its chimney',
  },
  {
    id: 'tambour-major', name: t('Tambour-major', 'Drum Major'), act: 2, tier: 'normal', hp: [106, 122], armor: 120,
    moves: [
      move('roulement', t('Roulement', 'Drum Roll'), 'attackDebuff', shot(10, 130), status('puissance', 2, 'team'), status('dessoude', 1, 'target')),
      move('baguettes', t('Baguettes', 'Drumsticks'), 'attack', shot(10, 150, 2)),
      move('marche-forcee', t('Marche forcée', 'Forced March'), 'attackDefend', shot(10, 150), plating(10, 'team')),
    ],
    ai: cycle('roulement', 'baguettes', 'marche-forcee'),
    look: { size: 'm', hull: 'cart', turret: 'wide', gun: 'twin', paint: '#c0392b', accent: '#f3e6c4', camo: 'stripes' },
    art: 'a wind-up tin drum on wheels with red and cream lacquer, two wooden drumsticks raised like twin barrels, big brass key turning behind',
  },
  {
    // Blindage 8 qui fond deux fois plus vite : un ricochet dessus n'est jamais perdu.
    id: 'carton-pate', name: t('Carton-pâte', 'Papier-Mâché'), act: 2, tier: 'normal', hp: [95, 106], armor: 200,
    mods: { wear: 20 },
    moves: [
      move('paravent', t('Paravent', 'Folding Screen'), 'defend', plating(12, 'team')),
      move('gifle', t('Gifle de carton', 'Cardboard Slap'), 'attack', shot(20, 150)),
      move('couche-de-plus', t('Une couche de plus', 'One More Layer'), 'attackDefend', shot(12, 150), armor(20)),
    ],
    ai: cycle('gifle', 'paravent', 'couche-de-plus'),
    look: { size: 'l', hull: 'boxy', turret: 'box', gun: 'short', paint: '#b98d5a', accent: '#e6d5b0', camo: 'bare', extras: ['tarp'] },
    art: 'a bulky tank made of layered papier-mâché and corrugated cardboard, torn soggy corners, cardboard tube barrel, held together with string in an attic',
  },
  {
    // Il prend ton blindage et le garde. Plus il vit, plus l'écart se creuse.
    id: 'aimant', name: t('Aimant', 'Magnet'), act: 2, tier: 'normal', hp: [142, 160], armor: 150,
    moves: [
      move('attraction', t('Attraction', 'Attraction'), 'attackDebuff', shot(13, 150), tear(40), armor(20)),
      move('inversion', t('Inversion des pôles', 'Polarity Flip'), 'attack', shot(19, 150)),
      move('limaille', t('Limaille', 'Iron Filings'), 'attackDefend', shot(12, 150), plating(10)),
    ],
    ai: cycle('attraction', 'inversion', 'limaille'),
    look: { size: 'm', hull: 'halftrack', turret: 'twin', gun: 'claw', paint: '#d13a34', accent: '#d5d9dc', camo: 'none', extras: ['tools'] },
    art: 'a model halftrack carrying a big red horseshoe magnet with silver tips, screws, pins and tiny armor plates flying toward it through the air',
  },
  {
    // Un miroir : chaque ricochet revient sur le tireur. Mauvais mur, bonne cible.
    id: 'boule-de-noel', name: t('Boule de Noël', 'Bauble'), act: 2, tier: 'normal', hp: [99, 112], armor: 160,
    hooks: [{ on: 'deflect', do: [{ op: 'damage', n: 4, to: 'target' }] }],
    moves: [
      move('guirlande', t('Guirlande', 'Tinsel Whip'), 'attack', shot(10, 150, 2)),
      move('scintiller', t('Scintiller', 'Twinkle'), 'attackDebuff', shot(12, 150), status('aveugle', 1, 'target')),
      move('givre', t('Faux givre', 'Fake Frost'), 'defend', plating(8), armor(20), status('puissance', 1, 'self')),
    ],
    ai: { kind: 'random', first: 'scintiller', moves: [{ move: 'guirlande', w: 3, maxRow: 2 }, { move: 'scintiller', w: 3, maxRow: 1 }, { move: 'givre', w: 2, maxRow: 1 }] },
    look: { size: 'm', hull: 'cart', turret: 'dome', gun: 'twin', paint: '#c9a227', accent: '#a61e2e', camo: 'none', extras: ['lights'] },
    art: 'a shiny golden glass ornament ball mounted as a turret on a small model chassis wrapped in red tinsel, reflecting a warped attic window',
  },
  {
    // Un gros coup tous les trois tours, annoncé par la chauffe.
    id: 'repasseuse', name: t('Repasseuse', 'Steam Iron'), act: 2, tier: 'normal', hp: [188, 211], armor: 180,
    moves: [
      move('jet-de-vapeur', t('Jet de vapeur', 'Steam Jet'), 'attackDebuff', shot(11, 130), status('incendie', 3, 'foes')),
      move('chauffe', t('Remise en chauffe', 'Reheat'), 'attackDefend', shot(10, 130), plating(14), status('visee', 20, 'self')),
      move('coup-de-fer', t('Coup de fer', 'Hot Press'), 'attack', shot(28, 170)),
    ],
    ai: cycle('jet-de-vapeur', 'chauffe', 'coup-de-fer'),
    look: { size: 'l', hull: 'sloped', turret: 'none', gun: 'flame', paint: '#8d959b', accent: '#5a3422', camo: 'bare', extras: ['skirts'] },
    art: 'an old cast-iron clothes iron rebuilt as a heavy tank, pointed steel prow, wooden handle on top, white steam blasting from side vents',
  },
  {
    // Elle vise le deck, pas les PV, puis file : la chasser ou l'ignorer ?
    id: 'souris', name: t('Souris à ressort', 'Wind-Up Mouse'), act: 2, tier: 'normal', hp: [82, 91], armor: 80,
    moves: [
      move('grignoter-les-fils', t('Ronger les fils', 'Gnaw the Wires'), 'attackDebuff', shot(12, 150), malus('enrayage')),
      move('cavalcade', t('Cavalcade', 'Scamper'), 'attack', shot(10, 150, 2), status('fumigene', 1, 'self')),
      move('filer', t('Filer', 'Scurry Off'), 'escape', { op: 'escape' }),
    ],
    ai: cycle('grignoter-les-fils', 'cavalcade', 'grignoter-les-fils', 'cavalcade', 'filer'),
    look: { size: 's', hull: 'light', turret: 'none', gun: 'claw', paint: '#7f8288', accent: '#e5a3a0', camo: 'none', extras: ['antenna'] },
    art: 'a gray clockwork toy mouse with small tank tracks and a big winding key, biting through a colored electric wire on wooden attic floorboards',
  },
  {
    // Le disque accélère : un obus, puis deux, puis trois. Il faut casser le rythme avant le 78 tours.
    id: 'gramophone', name: t('Gramophone', 'Gramophone'), act: 2, tier: 'elite', hp: [258, 276], armor: 150,
    moves: [
      move('trente-trois', t('33 tours', '33 RPM'), 'attack', shot(11, 150)),
      move('quarante-cinq', t('45 tours', '45 RPM'), 'attack', shot(9, 150, 2)),
      move('soixante-dix-huit', t('78 tours', '78 RPM'), 'attack', shot(8, 150, 3)),
      move('disque-raye', t('Disque rayé', 'Scratched Record'), 'debuff', malus('enrayage', 1, 'draw', 'foes'), status('puissance', 2, 'self'), plating(12)),
    ],
    ai: cycle('trente-trois', 'quarante-cinq', 'soixante-dix-huit', 'disque-raye'),
    look: { size: 'l', hull: 'boxy', turret: 'cone', gun: 'autocannon', paint: '#6b3f22', accent: '#d9a441', camo: 'none' },
    art: 'an antique gramophone on tank tracks, large flared brass horn aimed forward like a cannon, spinning black record sending visible sound ripples through dust',
  },
  {
    // Il croque les blindages usés : passer son tour sous 4 de blindage coûte cher.
    id: 'casse-noix', name: t('Casse-noix', 'Nutcracker'), act: 2, tier: 'elite', hp: [300, 323], armor: 180,
    moves: [
      move('denter', t('Coup de dents', 'Teeth First'), 'attackDebuff', shot(10, 150, 2), tear(20)),
      move('croquer', t('Croquer', 'Crack Open'), 'attack',
        { op: 'if', c: { k: 'counter', of: 'targetArmor', lte: 60 }, then: [{ op: 'damage', n: 14, to: 'target' }] }, shot(24, 170)),
      move('garde-a-vous', t('Garde-à-vous', 'Stand to Attention'), 'attackDefend', shot(14, 150), plating(14), armor(10)),
    ],
    ai: cycle('denter', 'croquer', 'garde-a-vous', 'croquer'),
    look: { size: 'l', hull: 'long', turret: 'tower', gun: 'claw', paint: '#a93226', accent: '#1f2d3d', camo: 'none', extras: ['spikes'] },
    art: 'a painted wooden nutcracker figure fused into a tall model tank, oversized hinged jaw with white teeth crushing a gray plastic turret like a walnut',
  },
  {
    // Trois coques l'une dans l'autre : moins de blindage à chaque fois, mais des coups plus nombreux.
    id: 'gigogne', name: t('Gigogne', 'Nesting Doll'), act: 2, tier: 'elite', hp: [304, 327], armor: 220,
    moves: [
      move('grande-coque', t('Grande coque', 'Big Shell'), 'attack', shot(24, 170)),
      move('ventre-rond', t('Ventre rond', 'Round Belly'), 'attackDefend', shot(15, 150), plating(16)),
      move('coque-moyenne', t('Coque moyenne', 'Middle Shell'), 'attack', shot(12, 150, 2)),
      move('petite-derniere', t('Petite dernière', 'Smallest One'), 'attack', shot(10, 170, 3)),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('grande-coque', 'ventre-rond') },
        { belowPct: 66, ai: cycle('coque-moyenne', 'coque-moyenne', 'ventre-rond'), onEnter: [armor(-60), plating(12)] },
        { belowPct: 33, ai: cycle('petite-derniere', 'petite-derniere', 'ventre-rond'), onEnter: [armor(-60), plating(12)] },
      ],
    },
    look: { size: 'l', hull: 'bunker', turret: 'dome', gun: 'twin', paint: '#1f7a6d', accent: '#e8b84a', camo: 'blotch' },
    art: 'a glossy teal wooden nesting doll shaped like a rounded tank, its upper half lifted open revealing a smaller armored doll tank inside',
  },
  {
    // Boss : il tourne en rond. Dans le tunnel on ne perce rien, à la sortie il charge.
    id: 'grand-circuit', name: t('Le Grand Circuit', 'The Grand Loop'), act: 2, tier: 'boss', hp: [525, 550], armor: 180,
    moves: [
      move('aiguillage', t('Aiguillage', 'Switch Track'), 'attackDebuff', shot(6, 150, 2), status('dechenille', 2, 'target')),
      move('tamponnement', t('Tamponnement', 'Ramming'), 'attack', shot(15, 170)),
      move('tunnel', t('Tunnel', 'Tunnel'), 'defend', armor(120, 'turn'), plating(16), status('visee', 40, 'self')),
      move('sortie-de-tunnel', t('Sortie de tunnel', 'Out of the Tunnel'), 'attackDebuff', shot(29, 170), status('incendie', 2, 'foes')),
      move('deraillement', t('Déraillement', 'Derailment'), 'attack', shot(9, 170, 3)),
      move('a-toute-vapeur', t('À toute vapeur', 'Full Steam'), 'attack', shot(15, 170), status('puissance', 1, 'self')),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('tamponnement', 'aiguillage', 'tunnel', 'sortie-de-tunnel') },
        { belowPct: 60, ai: cycle('aiguillage', 'tunnel', 'sortie-de-tunnel'), onEnter: [{ op: 'summon', enemy: 'souris', n: 1 }, plating(20)] },
        { belowPct: 30, ai: cycle('a-toute-vapeur', 'deraillement'), onEnter: [armor(-80), status('puissance', 2, 'self')] },
      ],
    },
    look: { size: 'xl', hull: 'train', turret: 'twin', gun: 'huge', paint: '#1d3557', accent: '#d9a441', camo: 'none', extras: ['chimney', 'plow', 'lights'] },
    art: 'an enormous navy blue model locomotive with gold trim, two gun turrets and a snow plough, bursting out of a papier-mâché tunnel on toy rails',
  },
  {
    // Boss : une horloge. Le cycle est exact, puis le ressort casse et plus rien n'est à l'heure.
    id: 'coucou', name: t('Le Coucou', 'The Cuckoo'), act: 2, tier: 'boss', hp: [514, 540], armor: 160,
    moves: [
      move('tic', t('Tic', 'Tick'), 'attack', shot(16, 150), status('visee', 20, 'self')),
      move('tac', t('Tac', 'Tock'), 'attackDefend', shot(10, 150), plating(14), status('puissance', 1, 'self')),
      move('coucou-coucou', t('Coucou ! Coucou !', 'Cuckoo! Cuckoo!'), 'attack', shot(8, 150, 3)),
      move('remontoir', t('Remontoir', 'Rewind'), 'defend', plating(20), armor(20), status('puissance', 2, 'self')),
      move('treizieme-coup', t('Treizième coup', 'Thirteenth Stroke'), 'attackDebuff', shot(28, 170), malus('rouille', 1, 'draw')),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('tic', 'tac', 'coucou-coucou', 'remontoir') },
        {
          belowPct: 50,
          ai: {
            kind: 'random', first: 'treizieme-coup',
            moves: [{ move: 'tic', w: 2, maxRow: 1 }, { move: 'tac', w: 2, maxRow: 1 }, { move: 'coucou-coucou', w: 3, maxRow: 1 }, { move: 'treizieme-coup', w: 2, maxRow: 1 }],
          },
          onEnter: [{ op: 'cleanse', to: 'self' }, status('puissance', 2, 'self')],
        },
      ],
    },
    look: { size: 'xl', hull: 'bunker', turret: 'box', gun: 'mortar', paint: '#5b3a21', accent: '#7fa650', camo: 'none', extras: ['chimney', 'spikes'] },
    art: 'a giant carved wooden cuckoo clock on caterpillar tracks, pine cone weights swinging, little door open with a mechanical bird aiming a brass mortar',
  },
];

// ─── Acte III : La Vitrine ────────────────────────────────────────────────────────────────────────
const act3: EnemyDef[] = [
  {
    // L'usure ne prend pas sur lui : il faut du PEN, le Flanc ou de l'arrachage.
    id: 'chrome', name: t('Miroir chromé', 'Chrome Mirror'), act: 3, tier: 'normal', hp: [230, 255], armor: 225,
    mods: { wear: -20 },
    moves: [
      move('trait-net', t('Trait net', 'Clean Line'), 'attack', shot(27, 220)),
      move('double-eclat', t('Double éclat', 'Double Gleam'), 'attack', shot(14, 200, 2)),
      move('eblouir', t('Éblouir', 'Dazzle'), 'attackDebuff', shot(12, 180), status('aveugle', 1, 'foes')),
    ],
    ai: cycle('eblouir', 'trait-net', 'double-eclat'),
    look: { size: 'm', hull: 'sloped', turret: 'wide', gun: 'long', paint: '#dfe6ea', accent: '#6fb7d6', camo: 'bare' },
    art: 'a sleek wedge-shaped model tank with flawless mirror chrome finish, reflecting glass shelves and warm spotlights, bright glint on its long barrel',
  },
  {
    // Tout dans le canon, rien dans la caisse : à percer avant qu'il ait fini d'astiquer.
    id: 'nez-de-laiton', name: t('Nez de laiton', 'Brass Nose'), act: 3, tier: 'normal', hp: [190, 216], armor: 165,
    moves: [
      move('astiquer', t('Astiquer', 'Polish Up'), 'attackDefend', shot(11, 200), plating(12), status('visee', 40, 'self')),
      move('grand-tir', t('Grand tir', 'Grand Shot'), 'attack', shot(34, 260)),
    ],
    ai: cycle('astiquer', 'grand-tir'),
    look: { size: 'm', hull: 'cart', turret: 'none', gun: 'huge', paint: '#c99a3b', accent: '#5e4420', camo: 'bare' },
    art: 'a polished brass cannon barrel absurdly long for its tiny wheeled model carriage, resting on dark velvet, a soft cloth and polish smear beside it',
  },
  {
    // Moins il en reste, plus ils valent cher : l'ordre et le moment des destructions comptent.
    id: 'serie-limitee', name: t('Série limitée', 'Limited Run'), act: 3, tier: 'normal', hp: [185, 202], armor: 180,
    hooks: [{ on: 'allyDown', do: [status('puissance', 3, 'self'), plating(8)] }],
    moves: [
      move('exemplaire', t('Exemplaire numéroté', 'Numbered Copy'), 'attack', shot(18, 180)),
      move('tir-de-serie', t('Tir de série', 'Production Run'), 'attack', shot(11, 180, 2)),
      move('certificat', t('Certificat', 'Certificate'), 'defend', plating(10), status('puissance', 1, 'self')),
    ],
    ai: { kind: 'random', moves: [{ move: 'exemplaire', w: 3, maxRow: 2 }, { move: 'tir-de-serie', w: 3, maxRow: 2 }, { move: 'certificat', w: 2, maxRow: 1 }] },
    look: { size: 's', hull: 'light', turret: 'box', gun: 'long', paint: '#24507a', accent: '#e3c567', camo: 'splinter', extras: ['antenna'] },
    art: 'a small midnight-blue collector model tank with gold splinter camouflage, standing on a round black display base with a blank brass plate',
  },
  {
    // Il vitre tout son camp et sème des éclats dans les pioches.
    id: 'vitrier', name: t('Vitrier', 'Glazier'), act: 3, tier: 'normal', hp: [260, 294], armor: 200,
    moves: [
      move('double-vitrage', t('Double vitrage', 'Double Glazing'), 'defend', plating(14, 'team'), status('soudure', 3, 'self')),
      move('bris-de-glace', t('Bris de glace', 'Broken Pane'), 'attackDebuff', shot(20, 200), malus('eclat')),
      move('coupe-verre', t('Coupe-verre', 'Glass Cutter'), 'attack', shot(14, 200, 2)),
    ],
    ai: cycle('bris-de-glace', 'double-vitrage', 'coupe-verre'),
    look: { size: 'l', hull: 'boxy', turret: 'crane', gun: 'short', paint: '#5fa8a0', accent: '#eaf4f4', camo: 'none', extras: ['tools', 'tarp'] },
    art: 'a pale green model truck with suction-cup crane arm carrying shimmering panes of glass on its sides, a few sharp shards falling beneath it',
  },
  {
    id: 'projecteur', name: t('Projecteur', 'Spotlight'), act: 3, tier: 'normal', hp: [202, 230], armor: 165,
    moves: [
      move('plein-feux', t('Pleins feux', 'Full Beam'), 'debuff', status('fissure', 2, 'target'), status('aveugle', 1, 'target')),
      move('faisceau', t('Faisceau brûlant', 'Burning Beam'), 'attackDebuff', shot(15, 200), status('incendie', 2, 'target')),
      move('mise-en-lumiere', t('Mise en lumière', 'In the Limelight'), 'attack', shot(12, 200), status('visee', 40, 'allies'), status('puissance', 1, 'allies')),
    ],
    ai: cycle('plein-feux', 'faisceau', 'mise-en-lumiere'),
    look: { size: 'm', hull: 'halftrack', turret: 'dish', gun: 'none', paint: '#2b2b2f', accent: '#ffe08a', camo: 'none', extras: ['lights', 'antenna'] },
    art: 'a black model halftrack carrying a huge theatre spotlight, blazing warm beam cutting through the dark of a glass cabinet, dust glittering in light',
  },
  {
    // Du marbre : énorme, lent, et chaque coup prévient longtemps à l'avance.
    id: 'socle', name: t('Socle de marbre', 'Marble Plinth'), act: 3, tier: 'normal', hp: [420, 456], armor: 270,
    moves: [
      move('poids-mort', t('Poids mort', 'Dead Weight'), 'attackDefend', shot(16, 200), plating(20)),
      move('basculer', t('Basculer', 'Topple'), 'attack', shot(36, 220)),
      move('fendre', t('Fendre la tablette', 'Crack the Shelf'), 'attackDebuff', shot(16, 200), status('dechenille', 2, 'foes')),
    ],
    ai: cycle('fendre', 'basculer', 'poids-mort'),
    look: { size: 'xl', hull: 'bunker', turret: 'wide', gun: 'mortar', paint: '#d8d3c8', accent: '#4c4b52', camo: 'blotch' },
    art: 'a heavy veined white marble plinth moving on hidden tracks, a wide squat stone turret on top, cracking the glass shelf beneath its weight',
  },
  {
    // Le ménage : il efface tes altérations et soigne ses voisins.
    id: 'plumeau', name: t('Plumeau', 'Feather Duster'), act: 3, tier: 'normal', hp: [232, 263], armor: 200,
    moves: [
      move('grand-menage', t('Grand ménage', 'Spring Clean'), 'buff', { op: 'cleanse', to: 'team' }, { op: 'heal', n: 10, to: 'team' }, status('puissance', 1, 'team')),
      move('moulinet', t('Moulinet', 'Twirl'), 'attack', shot(9, 180, 2)),
      move('chatouille', t('Chatouille', 'Tickle'), 'attackDebuff', shot(16, 200), status('dessoude', 2, 'target')),
    ],
    ai: cycle('moulinet', 'chatouille', 'grand-menage'),
    look: { size: 'm', hull: 'legs', turret: 'cone', gun: 'autocannon', paint: '#e58bab', accent: '#6b4a8c', camo: 'none' },
    art: 'a spindly walking machine on thin brass legs whose turret is a fluffy pink feather duster, sweeping gray dust off miniature tanks',
  },
  {
    // Il copie ton Renfort et le retourne contre toi : se couvrir juste ce qu'il faut.
    id: 'contrefacon', name: t('Contrefaçon', 'Counterfeit'), act: 3, tier: 'normal', hp: [272, 305], armor: 210,
    moves: [
      move('copie-conforme', t('Copie conforme', 'Carbon Copy'), 'attackDefend',
        { op: 'if', c: { k: 'counter', of: 'targetPlating', gte: 10 }, then: [plating(20)], else: [plating(8)] }, shot(15, 200)),
      move('imitation', t('Pâle imitation', 'Pale Imitation'), 'attack', shot({ base: 18, per: 0.5, of: 'targetPlating', max: 34 }, 200)),
      move('faux-numero', t('Faux numéro', 'Fake Serial'), 'attackDebuff', shot(18, 200), malus('bavure', 1, 'draw')),
    ],
    ai: cycle('imitation', 'copie-conforme', 'faux-numero'),
    look: { size: 'm', hull: 'boxy', turret: 'box', gun: 'long', paint: '#8c7a4f', accent: '#c94f7c', camo: 'splinter', extras: ['jerrycans', 'putty'] },
    art: 'a clumsy fake model tank with mismatched colors, visible putty seams and crooked wheels, posing proudly beside the shadow of an elegant original',
  },
  {
    id: 'tesson', name: t('Tesson', 'Glass Shard'), act: 3, tier: 'minion', hp: [179, 196], armor: 120,
    moves: [
      move('estafilade', t('Estafilade', 'Slash'), 'attack', shot(15, 180)),
      move('echarde', t('Écharde', 'Splinter'), 'attackDebuff', shot(9, 180), malus('eclat')),
    ],
    ai: { kind: 'random', first: 'estafilade', moves: [{ move: 'estafilade', w: 2, maxRow: 2 }, { move: 'echarde', w: 1, maxRow: 1 }] },
    look: { size: 's', hull: 'light', turret: 'cone', gun: 'drill', paint: '#a9d6e5', accent: '#f1faff', camo: 'bare' },
    art: 'a jagged triangular shard of pale blue glass balanced on miniature tank tracks, sharp glowing edges, tiny cracks spreading across a mirror shelf',
  },
  {
    // Une pièce de maître se restaure : son blindage revient tous les quatre tours.
    id: 'piece-unique', name: t('Pièce unique', 'One of a Kind'), act: 3, tier: 'elite', hp: [505, 540], armor: 245,
    startStatuses: { vernis: 3 },
    moves: [
      move('signature', t('Signature', 'Signature'), 'attack', shot(39, 220)),
      move('detail-soigne', t('Détail soigné', 'Fine Detail'), 'attack', shot(18, 200, 2)),
      move('patine', t('Patine', 'Weathering'), 'attackDefend', shot(24, 200), status('puissance', 2, 'self'), status('soudure', 4, 'self')),
      move('restauration', t('Restauration', 'Restoration'), 'attackDefend', shot(19, 200), armor(40), plating(18), status('vernis', 1, 'self')),
    ],
    ai: cycle('patine', 'signature', 'detail-soigne', 'restauration'),
    look: { size: 'l', hull: 'sloped', turret: 'casemate', gun: 'long', paint: '#7b1e2b', accent: '#e6c35c', camo: 'none', extras: ['skirts'] },
    art: 'an exquisite deep crimson and gold hand-painted model tank under a glass dome, a fine sable brush retouching its armor with fresh varnish',
  },
  {
    // Il note sévèrement les tanks abîmés : ses gros coups suivent tes PV manquants.
    id: 'juge', name: t('Juge de concours', 'Contest Judge'), act: 3, tier: 'elite', hp: [462, 485], armor: 210,
    moves: [
      move('examen', t('Examen à la loupe', 'Close Inspection'), 'debuff', status('fissure', 2, 'target'), malus('bavure', 2, 'draw')),
      move('eliminatoire', t('Note éliminatoire', 'Failing Grade'), 'attack', shot({ base: 18, per: 0.25, of: 'targetMissingHp', max: 32 }, 220)),
      move('penalite', t('Pénalités', 'Point Deductions'), 'attack', shot(12, 200, 2)),
      move('coup-de-tampon', t('Recalé', 'Rejected'), 'attackDefend', shot(20, 200), plating(15, 'team')),
    ],
    ai: cycle('penalite', 'examen', 'eliminatoire', 'coup-de-tampon'),
    look: { size: 'l', hull: 'halftrack', turret: 'tower', gun: 'twin', paint: '#3c3f58', accent: '#d8d2c4', camo: 'none', extras: ['lights', 'tools'] },
    art: 'a stern dark model halftrack with a giant magnifying glass and a rubber stamp mounted on its tall turret, looming over nervous little tanks',
  },
  {
    // Une valse : la pirouette laisse le Flanc à découvert pendant ton tour, l'arabesque ferme tout.
    id: 'ballerine', name: t('Ballerine', 'Ballerina'), act: 3, tier: 'elite', hp: [485, 520], armor: 270,
    moves: [
      move('pirouette', t('Pirouette', 'Pirouette'), 'attack', shot(18, 200, 2), status('dechenille', 2, 'self')),
      move('arabesque', t('Arabesque', 'Arabesque'), 'attackDefend', shot(19, 200), armor(60, 'turn'), plating(16), status('puissance', 1, 'self')),
      move('grand-jete', t('Grand jeté', 'Grand Jeté'), 'attack', shot(41, 220)),
    ],
    ai: cycle('arabesque', 'pirouette', 'grand-jete'),
    look: { size: 'l', hull: 'legs', turret: 'dome', gun: 'long', paint: '#f2c9d1', accent: '#8fb8de', camo: 'none' },
    art: 'a graceful armored music box dancer, porcelain pink model tank turret spinning on one slender brass leg over a mirrored stage, gun arm extended',
  },
  {
    // Boss : il se sert sur ton tank. Trois phases : l'inventaire, la vitrine ouverte, la colère.
    id: 'collectionneur', name: t('Le Collectionneur', 'The Collector'), act: 3, tier: 'boss', hp: [827, 863], armor: 210,
    moves: [
      move('inventaire', t('Inventaire', 'Stocktaking'), 'attackDebuff', shot(11, 200), tear(40), armor(10)),
      move('griffe', t('Grande griffe', 'Great Claw'), 'attack', shot(28, 220)),
      move('sous-verre', t('Mise sous verre', 'Under Glass'), 'attackDefend', shot(8, 200), plating(26), malus('rouille')),
      move('trier', t('Trier les doubles', 'Sort Duplicates'), 'attack', shot(10, 200, 2)),
      move('tout-garder', t('Tout garder', 'Keep Everything'), 'attackDebuff', shot(12, 220), status('fissure', 2, 'foes'), status('puissance', 1, 'self')),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('inventaire', 'griffe', 'sous-verre') },
        { belowPct: 66, ai: cycle('trier', 'inventaire', 'griffe', 'sous-verre'), onEnter: [{ op: 'summon', enemy: 'tesson', n: 1 }, plating(20)] },
        { belowPct: 33, ai: cycle('tout-garder', 'sous-verre', 'griffe', 'trier'), onEnter: [{ op: 'cleanse', to: 'self' }, armor(10)] },
      ],
    },
    look: { size: 'xl', hull: 'legs', turret: 'crane', gun: 'claw', paint: '#3a2b4d', accent: '#c8a45c', camo: 'none', extras: ['tools', 'lights', 'tarp'] },
    art: 'a gigantic spider-like brass machine with velvet-gloved mechanical claws, picking up miniature tanks one by one and pinning them inside small glass boxes',
  },
  {
    // Boss final : trois couches de finition. L'apprêt use, la couleur embrouille, le vernis verrouille.
    id: 'chef-d-oeuvre', name: t("Le Chef-d'œuvre", 'The Masterpiece'), act: 3, tier: 'boss', hp: [920, 957], armor: 245,
    moves: [
      move('jet-d-appret', t("Jet d'apprêt", 'Primer Spray'), 'attack', shot(8, 180, 3)),
      move('sechage', t('Séchage', 'Drying Time'), 'attackDefend', shot(9, 200), plating(20), status('puissance', 2, 'self')),
      move('coup-de-pinceau', t('Coup de maître', 'Master Stroke'), 'attack', shot(30, 220)),
      move('lavis', t('Lavis brûlant', 'Burning Wash'), 'attackDebuff', shot(13, 200), status('incendie', 4, 'foes')),
      move('camaieu', t('Camaïeu', 'Tonal Blend'), 'attackDebuff', shot(9, 200, 2), status('aveugle', 1, 'foes'), status('dessoude', 1, 'foes')),
      move('couche-brillante', t('Couche brillante', 'Gloss Coat'), 'attackDefend', shot(13, 220), plating(18), status('vernis', 1, 'self'), status('puissance', 1, 'self')),
      move('exposition', t('Exposition', 'Exhibition'), 'attack', shot(36, 240)),
    ],
    ai: {
      kind: 'phases', phases: [
        { belowPct: 100, ai: cycle('jet-d-appret', 'coup-de-pinceau', 'sechage') },
        { belowPct: 66, ai: cycle('lavis', 'camaieu', 'coup-de-pinceau'), onEnter: [{ op: 'cleanse', to: 'self' }, armor(40), plating(20)] },
        { belowPct: 33, ai: cycle('couche-brillante', 'jet-d-appret', 'exposition'), onEnter: [{ op: 'cleanse', to: 'self' }, armor(40), status('vernis', 3, 'self'), plating(20)] },
      ],
    },
    look: { size: 'xl', hull: 'long', turret: 'wide', gun: 'huge', paint: '#efe9dc', accent: '#c0392b', camo: 'primer', extras: ['skirts', 'antenna', 'lights'] },
    art: 'a majestic oversized model tank half gray primer, half brilliant painted finish, gleaming under gallery spotlights on a rotating pedestal, brushes orbiting around it',
  },
];

const enemies: EnemyDef[] = [...act1, ...act2, ...act3];
export default enemies;
