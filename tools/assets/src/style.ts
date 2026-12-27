/**
 * Direction artistique « maquette 1/35 photographiée » : un bloc commun, décliné par famille.
 * Les consignes sont en anglais, langue la mieux suivie par le modèle. Google conseille de décrire ce
 * que l'on veut plutôt que ce que l'on refuse : les interdits tiennent en une phrase, à la fin.
 */
import type { TankLook } from '@angle-mort/engine';

export const FAMILIES = ['card', 'enemy', 'tank', 'relic', 'potion', 'event', 'bg', 'terrain'] as const;
export type Family = (typeof FAMILIES)[number];

export interface FamilySpec {
  label: string;
  /** Format demandé au modèle (1K : 4:3 = 1152×864, 3:2 = 1248×832, 16:9 = 1344×756). */
  aspect: '1:1' | '4:3' | '3:2' | '16:9' | '9:16';
  /** Sujet détouré : PNG à fond transparent, rogné à la publication. */
  cutout: boolean;
  /** Taille publiée. Détouré : boîte maximale ; plein cadre : dimensions exactes. */
  out: { w: number; h: number; quality: number; square?: boolean };
}
export const SPECS: Record<Family, FamilySpec> = {
  card: { label: 'Cartes', aspect: '4:3', cutout: false, out: { w: 640, h: 480, quality: 80 } },
  enemy: { label: 'Ennemis', aspect: '3:2', cutout: true, out: { w: 900, h: 640, quality: 84 } },
  tank: { label: 'Tanks jouables', aspect: '3:2', cutout: true, out: { w: 900, h: 640, quality: 86 } },
  relic: { label: 'Artefacts', aspect: '1:1', cutout: true, out: { w: 256, h: 256, quality: 84, square: true } },
  potion: { label: 'Ravitaillements', aspect: '1:1', cutout: true, out: { w: 256, h: 256, quality: 84, square: true } },
  event: { label: 'Événements', aspect: '16:9', cutout: false, out: { w: 1280, h: 720, quality: 80 } },
  bg: { label: 'Décors', aspect: '16:9', cutout: false, out: { w: 1920, h: 1080, quality: 78 } },
  terrain: { label: 'Terrains de carte', aspect: '9:16', cutout: false, out: { w: 1360, h: 2418, quality: 74 } },
};

const LENS = '90mm macro lens, warm desk-lamp key light from the upper left, soft cool fill light';
/** Première ligne de la consigne : prise de vue et lumière, ce que le modèle suit le mieux en tête. */
const CAMERA: Record<'vehicle' | 'object' | 'scene' | 'place' | 'above', string> = {
  vehicle: `Macro photograph of a hand-built 1/35 scale plastic model kit, taken by its maker at eye level with the model. ${LENS}, the whole model in crisp focus.`,
  object: `Macro photograph of a small hobby item from a 1/35 scale modeller's workshop. ${LENS}, the whole item in crisp focus.`,
  scene: `Macro photograph of a handmade 1/35 scale plastic diorama, taken from the height of the tiny models. ${LENS}, crisp focus on the subject, soft blur elsewhere.`,
  place: 'Macro photograph taken from the height of a 1/35 scale model standing on the surface. Wide view, cinematic light, deep soft blur in the distance.',
  above: 'Overhead photograph of a handmade 1/35 scale diorama board, the camera pointing straight down like a map, no horizon and no sky. Even sharpness from edge to edge, one soft lamp from the upper left giving short gentle shadows.',
};
const SHOT: Record<Family, keyof typeof CAMERA> = { card: 'scene', enemy: 'vehicle', tank: 'vehicle', relic: 'object', potion: 'object', event: 'scene', bg: 'place', terrain: 'above' };
const MATERIALS = 'Everything is a small handmade object: injection-moulded styrene, raised rivets and panel lines, airbrushed acrylic paint with a fine orange-peel texture, dry-brushed edges, tiny beads of dried glue, sprue-gate scars. Smoke is teased cotton wool, sparks and blasts are painted plastic and torn paper, water and glue are clear resin.';
const PALETTE = 'Colour palette: cutting-mat green #1f6b55, sand yellow #c9a05a, brick red #c4452c, steel blue #4f6f8a, brass #c98f2e, cream paper #f6f5f0, dark walnut #2a1c12. Rich contrast, slightly saturated, charming and a little mischievous rather than grim.';
/** Silhouettes : le client veut des engins inventés. On décrit la caricature voulue, mieux suivie qu'un interdit. */
const DESIGN = 'an original, slightly caricatured invention of the modeller, kitbashed from leftover parts: chunky toy proportions, a short stubby hull, an oversized turret or cabin, fat tracks, big rivets and one quirky detail that gives it its own silhouette';
/** Dans une scène, le sujet ne décrit pas le char : sans ce portrait, le modèle revient à un char célèbre. */
const FANCIFUL = 'Any tank in the scene is a whimsical invented miniature: a plump rounded hull like a bread loaf, a smooth dome turret like a bottle cap or a thimble, a plain brass-tube gun, a single row of three or four big identical button-like road wheels under wide smooth mudguards.';
const DESIGNS: Partial<Record<Family, string>> = {
  enemy: `The vehicle is ${DESIGN}.`, tank: `The vehicle is ${DESIGN}.`,
  card: FANCIFUL, event: FANCIFUL, relic: FANCIFUL, potion: FANCIFUL,
};
const EXCLUSIONS = 'Paint jars, tubes, boxes and tools are completely plain: solid-colour lids, bare glass, unprinted cardboard, never a brand. Every surface is blank and unmarked: no letters, words, numbers, logos, labels, captions or watermarks anywhere. All vehicles are invented toy designs, never a real-world tank. Decals are only small animals or simple geometric shapes: no national insignia, flags, crosses or stars. People appear only if the subject mentions them, as whimsical civilian-looking toy figurines without any military uniform or peaked cap, or as the hands of the hobbyist. No blood.';

const CUTOUT_VEHICLE = (side: 'left' | 'right'): string =>
  `Isolated subject, studio product cutout on a transparent background: exactly one complete model vehicle in strict side profile, its front and its gun pointing to the ${side} edge of the image. The whole vehicle is visible, tracks or wheels level, centred, filling about 85% of the width with a small empty margin on all four sides, the gun barrel fully inside the frame. ` +
  'Only the vehicle and what is attached to it are shown. Any place, ground or prop named in the description sets the mood and is left out: no ground, no base, no cast shadow.';
const CUTOUT_OBJECT = 'Isolated subject, studio product cutout on a transparent background: one compact object or one tight group of touching objects, three-quarter view, centred, filling about 85% of the frame, with a bold simple silhouette that still reads as a tiny icon. Any table, mat or backdrop named in the description is left out: no ground, no cast shadow.';

const FRAMING: Record<Family, string> = {
  card: 'Full-bleed game card illustration. One clear focal subject, large and centred, about two thirds of the frame, readable at thumbnail size. Dynamic diagonal composition. Behind it, a simple, strongly blurred hobby workbench. Keep the corners free of important details.',
  enemy: CUTOUT_VEHICLE('left'),
  tank: `${CUTOUT_VEHICLE('right')} This is a hero vehicle: the most lovingly built and finely weathered kit of the collection.`,
  relic: CUTOUT_OBJECT,
  potion: `${CUTOUT_OBJECT} It is a small single-use hobby supply.`,
  event: 'Wide cinematic storybook tableau. A model tank is tiny next to ordinary workshop objects that look enormous. Clear focal point near the centre, calm darker edges, shallow depth of field.',
  bg: 'Wide empty stage for a game: scenery only, without any vehicle. The horizon sits at about 40% of the height; the lower 60% is a flat, open, uncluttered surface where models will be placed later. The far background is strongly blurred. Even, slightly dark exposure, soft vignette, no strong focal point.',
  terrain: 'Tall vertical game board seen exactly from above, filling the whole frame edge to edge. Scenery only: no vehicle, no figure, no tool, no road and no path. Landmarks sit along the left and right edges; the wide central band stays open, calm and low in contrast because playing pieces will be placed on it. The upper sixth is one wide, round, scorched clearing, darker than the rest. Medium-dark exposure.',
};

/** Autres prises d'un même sujet : une nuance différente, jamais un autre cadrage pour les profils. */
const TAKES_CUTOUT = [
  'Finish: chunkier proportions and heavier weathering.', 'Finish: cleaner fresh paint with sharper dry-brushed edges.', 'Finish: more tiny accessories attached, straps, tools and tubes.',
  'Finish: slimmer proportions, bolder paint pattern.', 'Finish: rounder toy-like shapes, glossy paint.', 'Finish: visibly improvised build with mismatched spare parts.',
] as const;
const TAKES_SCENE = [
  'Composition: lower camera, the subject looms larger.', 'Composition: slightly higher camera, tighter crop on the focal subject.', 'Composition: stronger lamp glow and deeper shadows.',
  'Composition: cooler evening light with one warm highlight.', 'Composition: mirrored diagonal, more depth between the planes.', 'Composition: calmer and simpler, fewer objects.',
] as const;

/** Consigne propre à la n-ième prise (n ≥ 1). Le texte est unique par prise : il sert à reconnaître les résultats du lot. */
export function takeNote(family: Family, n: number): string {
  if (n <= 1) return '';
  const notes = SPECS[family].cutout ? TAKES_CUTOUT : TAKES_SCENE, i = n - 2;
  const first = notes[i % notes.length] ?? '', round = Math.floor(i / notes.length);
  // Au-delà d'un tour complet, on combine avec une autre nuance, puis on répète la combinaison.
  return round === 0 ? first : `${first} ${Array.from({ length: round }, (_, k) => notes[(i + 1 + k) % notes.length]).join(' ')}`;
}

const SIZE: Record<TankLook['size'], string> = {
  s: 'a very small, light vehicle', m: 'a medium-sized vehicle', l: 'a large, heavy vehicle', xl: 'an enormous vehicle, packed with tiny details that show its scale',
};
const CAMO: Record<NonNullable<TankLook['camo']>, string> = {
  none: '', stripes: 'wavy airbrushed stripes', blotch: 'soft camouflage blotches', splinter: 'hard-edged splinter camouflage',
  bare: 'large areas of unpainted grey plastic', primer: 'patches of grey primer showing through', rust: 'rust streaks and chipped paint',
};
/**
 * Couleurs et gabarit du tank provisoire du jeu, pour que l'image finale lui ressemble. `rawMaterial` : la matière
 * est le sujet (chrome, laiton, carton...) ; lui ajouter de la peinture ou des plaques de plastique le contredirait.
 */
export function lookFacts(look: TankLook, rawMaterial = false): string {
  if (rawMaterial) return `It is ${SIZE[look.size]}. Its materials look exactly as described above, in place of paint and bare plastic. Overall tone ${look.paint}, touches of ${look.accent}.`;
  const camo = CAMO[look.camo ?? 'none'];
  return `It is ${SIZE[look.size]}. Main paint colour ${look.paint}, second colour ${look.accent}${camo ? `, ${camo}` : ''}.`;
}

export const REFERENCE_NOTE = 'The image above is a style reference only: match its photographic treatment, materials, palette and lighting. Do not copy its subject, pose or composition.';

export function imagePrompt(family: Family, subject: string, facts: string, n: number, framing = FRAMING[family]): string {
  const s = subject.trim().replace(/[.\s]+$/, '');
  return [CAMERA[SHOT[family]], `Subject: ${s}.`, facts, framing, DESIGNS[family] ?? '', MATERIALS, PALETTE, takeNote(family, n), EXCLUSIONS].filter(Boolean).join('\n');
}

// ─── Décors ───────────────────────────────────────────────────────────────────────────────────────
const PLACES = [
  { act: 1, place: 'a cosy hobby workbench at dusk. The floor is a green cutting mat with a pale grid; behind it, far out of focus, a wooden shelf whose plain cardboard boxes and unlabelled jars melt into soft blobs of colour; a green desk lamp casts a pool of warm light on the left' },
  { act: 2, place: 'a dusty attic at night. The floor is made of wide worn floorboards; behind, sloping beams, an old trunk and cardboard boxes; blue moonlight falls through a round window on the right and dust motes float in the air' },
  { act: 3, place: 'the grand display window of a model shop at night. The floor is deep burgundy velvet with brass trim; small spotlights shine from above; reflections play on the glass and colourful city lights are blurred outside' },
] as const;
const SCENES = [
  { scene: 'combat', what: 'A miniature battlefield waiting for its tanks. At mid-distance only: a ruined house front cut out of foam board, tufts of lichen, a little gravel and a broken matchstick fence. The foreground stays open' },
  { scene: 'map', what: 'A very large blank sheet of cream drafting paper lies flat and covers most of the floor, held by drawing pins at its corners, with an eraser and a pencil at the far edges. The paper is empty, evenly lit and low in contrast' },
  { scene: 'shop', what: 'A tiny market stall made of matchboxes, wooden sticks and a striped paper awning stands to one side, with trays of screws, spare wheels, paint jars and brass shells, lit by a string of tiny bulbs' },
  { scene: 'rest', what: 'A quiet maintenance corner: a small tea light glows in a tin lid like a campfire, with brushes standing in a glass, a folded cloth and a drying rack holding a few painted parts. Peaceful, warm and dim' },
] as const;
const TITLE_SCENE = 'The hero shot of the whole game: an empty road of model gravel leads towards a desk lamp that glows like a rising sun behind the silhouettes of ruined foam-board houses, with paint jars standing like towers on both sides';
/** Une seule lampe, celle du soleil levant : le décor de l'acte I en a déjà une autre, à gauche. */
const TITLE_PLACE = 'a hobby workbench at night, its far end lost in darkness; under the gravel, a green cutting mat with a pale grid; that lamp is the only light in the room';
/** L'écran-titre est une affiche, pas une scène vide : le cadrage des décors (« no strong focal point ») l'éteindrait. */
const TITLE_FRAMING = 'Wide cinematic key art, scenery only, without any vehicle. One strong focal point: the glowing lamp, just above the centre of the frame, with long warm rays and deep shadows reaching towards the viewer. The horizon sits at about 45% of the height. The upper third is calm, dark and open, and the lower corners stay simple.';

/** Plateaux de la carte d'acte, vus du ciel, du départ (en bas) à la clairière du boss (en haut). */
export const TERRAINS = [
  { act: 1, subject: 'a summer countryside board: soft green flock grass with sandy patches, tufts of lichen bushes, a shallow stream of clear resin crossing near the middle, tiny ruined foam-board farmhouses with red roofs, matchstick fences, small round trees at the edges' },
  { act: 2, subject: 'a winter board under blue moonlight: plaster snow with wind ripples and bare brown earth showing through, a frozen stream of cloudy resin crossing near the middle, small dark fir trees dusted white, a snowed-in log cabin, broken crates and matchstick barricades at the edges' },
  { act: 3, subject: 'an autumn board at night lit by warm shop spotlights: dark earth covered with rust, gold and burgundy crumbled leaves, a black resin canal with brass edges crossing near the middle, ruined grey stone townhouses, bronze street lamps glowing, crimson lichen trees at the edges' },
] as const;

export interface SceneDef { id: string; act: 1 | 2 | 3; scene: string; subject: string; framing?: string }
/** Décors attendus par le web sous la clé `bg/<acte>-<scène>`, plus l'écran-titre. */
export const BACKGROUNDS: SceneDef[] = [
  ...PLACES.flatMap(({ act, place }) => SCENES.map(({ scene, what }) => ({ id: `${act}-${scene}`, act, scene, subject: `${what}. Setting: ${place}` }))),
  { id: '1-title', act: 1, scene: 'title', subject: `${TITLE_SCENE}. Setting: ${TITLE_PLACE}`, framing: TITLE_FRAMING },
];
