/**
 * Casemate (chasseur de chars) : 40 cartes. Axes de deck qui se croisent :
 *  - Visée et PEN : atteindre 100 % de chance pour déclencher la Traversée ;
 *  - Affût : garder de l'énergie, des cartes et de la Visée pour le tour suivant ;
 *  - Enfilade : traverser ou balayer des ennemis alignés ;
 *  - Un seul gros obus : tirs chers, premier Tir du tour, bonus à la perforation.
 * Un pouvoir `turnStart` avec `perCombat: 1` veut dire « au début de ton prochain tour » ; `turnEnd`, « à la fin de ce tour ».
 * Rappel des durées : une altération à durée posée sur soi pendant son tour perd 1 dès la fin de ce tour. Il en faut donc 2.
 */
import type { CardDef, Cond } from '../types.ts';

/** L'ennemi va tirer, seul ou avec un autre effet. */
const ATTACKING: Cond = {
  k: 'any', cs: [{ k: 'targetIntent', is: 'attack' }, { k: 'targetIntent', is: 'attackDebuff' }, { k: 'targetIntent', is: 'attackDefend' }],
};

const cards: CardDef[] = [
  // ─── Départ ─────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'casemate-tir', pool: 'casemate', rarity: 'starter', type: 'shot',
    name: { fr: 'Tir tendu', en: 'Flat Shot' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 9, pen: 5 }],
    up: { effects: [{ op: 'shot', dmg: 11, pen: 7 }] },
    art: 'A long brass shell flying dead straight above a green cutting mat, its red pointed tip leading, a perfectly flat dashed trail of cotton smoke behind it',
  },
  {
    id: 'casemate-renfort', pool: 'casemate', rarity: 'starter', type: 'maneuver',
    name: { fr: 'Rondins ficelés', en: 'Tied Logs' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 5, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 8, to: 'self' }] },
    art: 'Three real twigs cut like tiny logs, tied with brown sewing thread against the flank of a plump sand-yellow toy tank with button-like wheels, bark texture in close-up',
  },
  {
    id: 'casemate-special-1', pool: 'casemate', rarity: 'starter', type: 'maneuver',
    name: { fr: 'Coup d’œil', en: 'Quick Peek' },
    flavor: { fr: 'Un œil fermé, l’autre à un centimètre du plastique.', en: 'One eye shut, the other a centimeter from the plastic.' },
    cost: 0, target: 'none',
    effects: [{ op: 'status', id: 'visee', n: 3, to: 'self' }, { op: 'plating', n: 3, to: 'self' }],
    up: { effects: [{ op: 'status', id: 'visee', n: 4, to: 'self' }, { op: 'plating', n: 5, to: 'self' }] },
    art: 'A single huge human eye seen through a round magnifying glass, looking along the barrel of a tiny tank model on a workbench, warm lamp light',
  },
  {
    id: 'casemate-special-2', pool: 'casemate', rarity: 'starter', type: 'shot',
    name: { fr: 'Obus perforant', en: 'Piercing Shell' },
    flavor: { fr: 'La notice conseille de percer à la main. La notice est lente.', en: 'The manual says to drill by hand. The manual is slow.' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 20, pen: 9 }],
    up: { effects: [{ op: 'shot', dmg: 26, pen: 11 }] },
    art: 'A fat brass shell with a red tip punching a clean round hole through a thick grey plastic armor plate, orange sparks and white splinters spraying out',
  },

  // ─── Communes ───────────────────────────────────────────────────────────────────────────────────
  {
    id: 'casemate-obus-long', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Obus effilé', en: 'Needle Shell' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 12, pen: 7 }],
    up: { effects: [{ op: 'shot', dmg: 15, pen: 8 }] },
    art: 'An extremely thin needle-pointed brass shell lying next to a sewing needle on graph paper, both casting long parallel shadows under a low lamp',
  },
  {
    id: 'casemate-tir-appuye', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Tir appuyé', en: 'Braced Shot' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 20, pen: 7, onPierce: [{ op: 'status', id: 'visee', n: 3, to: 'self' }] }],
    up: { effects: [{ op: 'shot', dmg: 26, pen: 7, onPierce: [{ op: 'status', id: 'visee', n: 4, to: 'self' }] }] },
    art: 'The long gun of a sand-yellow tank destroyer model resting on a stack of three wooden matchsticks, a neat ring of cotton smoke at the muzzle',
  },
  {
    id: 'casemate-enfilade', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Enfilade', en: 'Enfilade' },
    flavor: { fr: 'Bien rangés, c’est eux qui l’ont cherché.', en: 'They lined up. That one is on them.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 10, pen: 6, mods: { through: true } }],
    up: { effects: [{ op: 'shot', dmg: 12, pen: 7, mods: { through: true } }] },
    art: 'Three small grey tank models parked nose to tail, seen from the side, one bright brass rod passing straight through all of them like a skewer',
  },
  {
    id: 'casemate-retenir-son-souffle', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Retenir son souffle', en: 'Hold Your Breath' },
    flavor: { fr: 'Valable aussi pour poser les décalques.', en: 'Also applies to decals.' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 8, to: 'self' }, { op: 'status', id: 'visee', n: 2, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 10, to: 'self' }, { op: 'status', id: 'visee', n: 3, to: 'self' }] },
    art: 'A painted plastic crew figurine half out of its hatch, cheeks puffed out, eyes wide, two fingers pinching its nose, dust motes frozen in lamp light',
  },
  {
    id: 'casemate-filet', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Filet de camouflage', en: 'Camo Net' },
    cost: 1, target: 'none', retain: true,
    effects: [{ op: 'plating', n: 8, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 11, to: 'self' }] },
    art: 'A piece of gauze bandage dyed green and brown, draped over a low tank destroyer model so only the long gun sticks out, tiny leaves glued on',
  },
  {
    id: 'casemate-munition-choisie', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Munition choisie', en: 'Handpicked Round' },
    cost: 1, target: 'none',
    effects: [{ op: 'pilePick', from: 'draw', n: 1, type: 'shot' }, { op: 'status', id: 'visee', n: 3, to: 'self' }],
    up: { cost: 0 },
    art: 'Fine steel tweezers lifting one gleaming shell out of an open wooden box lined with felt, where eleven duller shells wait in neat rows',
  },
  {
    id: 'casemate-laisser-venir', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Laisser venir', en: 'Let Them Come' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 7, to: 'self' }, { op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 1 }] } }],
    up: { effects: [{ op: 'plating', n: 10, to: 'self' }, { op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 1 }] } }] },
    art: 'A tank destroyer model hidden behind a ruined cardboard wall, only its gun visible through a window, while tiny vehicle silhouettes approach in the background',
  },
  {
    id: 'casemate-tracante', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Traçante', en: 'Tracer Round' },
    flavor: { fr: 'Pour voir où tombera la suivante.', en: 'To see where the next one lands.' },
    cost: 0, target: 'enemy',
    effects: [{ op: 'shot', dmg: 4, pen: 5 }, { op: 'status', id: 'visee', n: 2, to: 'self' }],
    up: { effects: [{ op: 'shot', dmg: 6, pen: 5 }, { op: 'status', id: 'visee', n: 3, to: 'self' }] },
    art: 'A tiny glowing red shell drawing a bright luminous line through a dark diorama, lighting the edges of cardboard houses as it passes',
  },
  {
    id: 'casemate-obus-lourd', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Obus de cuivre', en: 'Copper Slug' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 25, pen: 6 }],
    up: { effects: [{ op: 'shot', dmg: 32, pen: 6 }] },
    art: 'A massive blunt copper shell as big as a figurine, carried on the shoulders of two struggling plastic crew members across a scratched workbench',
  },
  {
    id: 'casemate-recul', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Recul violent', en: 'Violent Recoil' },
    flavor: { fr: 'La chenille est restée sur place. Le reste, non.', en: 'The track stayed put. The rest did not.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 17, pen: 6 }, { op: 'status', id: 'dechenille', n: 2, to: 'self' }],
    up: { effects: [{ op: 'shot', dmg: 22, pen: 7 }, { op: 'status', id: 'dechenille', n: 2, to: 'self' }] },
    art: 'A tank destroyer model thrown backward by its own shot, front end lifted, one rubber track snapping loose and curling through the air behind it',
  },
  {
    id: 'casemate-fente-de-vision', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Fente de vision', en: 'Vision Slit' },
    cost: 1, target: 'none',
    effects: [
      { op: 'plating', n: 7, to: 'self' },
      { op: 'if', c: { k: 'counter', of: 'self:visee', gte: 3 }, then: [{ op: 'draw', n: 1 }] },
    ],
    up: {
      effects: [
        { op: 'plating', n: 9, to: 'self' },
        { op: 'if', c: { k: 'counter', of: 'self:visee', gte: 3 }, then: [{ op: 'draw', n: 2 }] },
      ],
    },
    art: 'Extreme close-up of a narrow horizontal slit in a sand-yellow plastic armor plate, two tiny painted eyes glinting in the dark behind it',
  },
  {
    id: 'casemate-ecrouteuse', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Casse-croûte', en: 'Crust Breaker' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'tear', n: 2, to: 'target' }, { op: 'shot', dmg: 7, pen: 6 }],
    up: { effects: [{ op: 'tear', n: 3, to: 'target' }, { op: 'shot', dmg: 9, pen: 6 }] },
    art: 'A wedge-nosed shell prying a thick crust of dried grey paint and plastic off the front of a tank model, chunks lifting like broken pie crust',
  },
  {
    id: 'casemate-balayer', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Balayer la ligne', en: 'Sweep the Line' },
    cost: 1, target: 'none',
    effects: [{ op: 'shot', dmg: 7, pen: 6, to: 'foes' }],
    up: { effects: [{ op: 'shot', dmg: 10, pen: 7, to: 'foes' }] },
    art: 'A wide flat paintbrush sweeping across a green mat like a broom, knocking over a whole row of small grey tank models in one stroke',
  },
  {
    id: 'casemate-moteur-coupe', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Moteur coupé', en: 'Engine Off' },
    flavor: { fr: 'De toute façon il n’y a pas de moteur dans la boîte.', en: 'The kit never came with an engine anyway.' },
    cost: 0, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnEnd', perCombat: 1, do: [{ op: 'plating', n: { per: 5, of: 'energy' }, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnEnd', perCombat: 1, do: [{ op: 'plating', n: { per: 7, of: 'energy' }, to: 'self' }] } }] },
    art: 'The open engine bay of a tank model seen from above, completely empty except for a small spider web and one forgotten bead of dried glue',
  },
  {
    id: 'casemate-premier-tir', pool: 'casemate', rarity: 'common', type: 'shot',
    name: { fr: 'Premier au pot', en: 'First in Line' },
    cost: 1, target: 'enemy',
    effects: [
      { op: 'shot', dmg: 10, pen: 6 },
      { op: 'if', c: { k: 'counter', of: 'shotsThisTurn', lte: 1 }, then: [{ op: 'plating', n: 4, to: 'self' }] },
    ],
    up: {
      effects: [
        { op: 'shot', dmg: 13, pen: 6 },
        { op: 'if', c: { k: 'counter', of: 'shotsThisTurn', lte: 1 }, then: [{ op: 'plating', n: 6, to: 'self' }] },
      ],
    },
    art: 'One gleaming shell standing alone at the front of a long queue of dull shells waiting in line on a wooden ruler, like customers',
  },
  {
    id: 'casemate-caisse-basse', pool: 'casemate', rarity: 'common', type: 'maneuver',
    name: { fr: 'Caisse basse', en: 'Low Profile' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 6, to: 'self' }, { op: 'armor', n: 2, to: 'self', dur: 'turn' }],
    up: { effects: [{ op: 'plating', n: 7, to: 'self' }, { op: 'armor', n: 4, to: 'self', dur: 'turn' }] },
    art: 'A very flat tank destroyer model squeezed under a steel ruler laid across two paint pots, its roof just touching the metal, shells flying above',
  },

  // ─── Peu communes ───────────────────────────────────────────────────────────────────────────────
  {
    id: 'casemate-telemetre', pool: 'casemate', rarity: 'uncommon', type: 'system',
    name: { fr: 'Télémètre', en: 'Rangefinder' },
    cost: 1, target: 'none',
    effects: [{ op: 'status', id: 'calibrage', n: 2, to: 'self' }, { op: 'status', id: 'puissance', n: 2, to: 'self' }],
    up: { effects: [{ op: 'status', id: 'calibrage', n: 2, to: 'self' }, { op: 'status', id: 'puissance', n: 3, to: 'self' }] },
    art: 'A wide miniature brass rangefinder with a glass lens at each end, clamped on the roof of a sand-yellow tank model, twin light beams crossing ahead',
  },
  {
    id: 'casemate-guet-apens', pool: 'casemate', rarity: 'uncommon', type: 'system',
    name: { fr: 'Guet-apens', en: 'Lying in Wait' },
    flavor: { fr: 'Le plus dur, c’est de ne pas ricaner.', en: 'The hard part is not giggling.' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnEnd', if: { k: 'counter', of: 'energy', gte: 1 }, do: [{ op: 'plating', n: 6, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnEnd', if: { k: 'counter', of: 'energy', gte: 1 }, do: [{ op: 'plating', n: 9, to: 'self' }] } }] },
    art: 'Night diorama of a railway bridge made of balsa wood, a tank destroyer model lurking in the shadow under the arch, only its muzzle catching moonlight',
  },
  {
    id: 'casemate-plein-fouet', pool: 'casemate', rarity: 'uncommon', type: 'shot',
    name: { fr: 'De plein fouet', en: 'Dead Center' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 20, pen: 8, onPierce: [{ op: 'status', id: 'fissure', n: 2, to: 'target' }] }],
    up: { effects: [{ op: 'shot', dmg: 25, pen: 9, onPierce: [{ op: 'status', id: 'fissure', n: 3, to: 'target' }] }] },
    art: 'A grey tank model hit exactly in the middle, long cracks spreading from the impact like a broken plate, the glue seams of the kit splitting open',
  },
  {
    id: 'casemate-ligne-de-mire', pool: 'casemate', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Ligne de mire', en: 'Line of Sight' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 8, per: 3, of: 'self:visee', max: 32 }, pen: 5 }],
    up: { effects: [{ op: 'shot', dmg: { base: 10, per: 3, of: 'self:visee', max: 43 }, pen: 6 }] },
    art: 'A taut red thread stretched from the muzzle of a tank destroyer model to a pin stuck in the hull of a distant grey tank, over a green mat',
  },
  {
    id: 'casemate-embrocher', pool: 'casemate', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Embrocher', en: 'Skewer' },
    flavor: { fr: 'À servir sans sauce.', en: 'Best served plain.' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 22, pen: 8, mods: { through: true, ignorePlating: true } }],
    up: { effects: [{ op: 'shot', dmg: 28, pen: 9, mods: { through: true, ignorePlating: true } }] },
    art: 'Four tiny plastic turrets threaded on a sharp brass wire like a kebab, resting across a paint pot on the workbench, tiny crumbs of plastic below',
  },
  {
    id: 'casemate-regler-la-hausse', pool: 'casemate', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Régler la hausse', en: 'Dial It In' },
    cost: 1, target: 'none',
    effects: [{ op: 'status', id: 'visee', n: { per: 1, of: 'self:visee' }, to: 'self' }],
    up: { cost: 0 },
    art: 'Steel tweezers delicately turning a tiny knurled brass dial on the side of a gun mount, a protractor standing behind it as a backdrop',
  },
  {
    id: 'casemate-compter-les-trous', pool: 'casemate', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Compter les trous', en: 'Count the Holes' },
    cost: 1, target: 'none',
    effects: [{ op: 'draw', n: { base: 2, per: 1, of: 'piercesThisTurn', max: 4 } }],
    up: { effects: [{ op: 'draw', n: { base: 3, per: 1, of: 'piercesThisTurn', max: 5 } }] },
    art: 'A plastic armor plate riddled with round holes held up against the lamp, beams of light pouring through each hole onto a waiting hand',
  },
  {
    id: 'casemate-poste-d-affut', pool: 'casemate', rarity: 'uncommon', type: 'system',
    name: { fr: 'Poste d’affût', en: 'Hunting Blind' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnStart', do: [{ op: 'status', id: 'visee', n: 2, to: 'self' }, { op: 'plating', n: 3, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnStart', do: [{ op: 'status', id: 'visee', n: 3, to: 'self' }, { op: 'plating', n: 5, to: 'self' }] } }] },
    art: 'A tiny wooden hut built from popsicle sticks on a mossy diorama hill, a long tank gun poking out of the window, a thermos beside it',
  },
  {
    id: 'casemate-bache', pool: 'casemate', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Sous la bâche', en: 'Under the Tarp' },
    cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'plating', n: 10, to: 'self' }, { op: 'status', id: 'fumigene', n: 1, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 14, to: 'self' }, { op: 'status', id: 'fumigene', n: 1, to: 'self' }] },
    art: 'A tank-shaped lump entirely covered by a crumpled olive paper tarp tied with string, one curious track wheel visible, cotton mist drifting around',
  },
  {
    id: 'casemate-cueillir', pool: 'casemate', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Cueillir au virage', en: 'Catch the Corner' },
    cost: 1, target: 'enemy',
    effects: [
      { op: 'shot', dmg: 11, pen: 7 },
      { op: 'if', c: ATTACKING, then: [{ op: 'status', id: 'enraye', n: 1, to: 'target' }] },
    ],
    up: {
      effects: [
        { op: 'shot', dmg: 14, pen: 7 },
        { op: 'if', c: ATTACKING, then: [{ op: 'status', id: 'enraye', n: 2, to: 'target' }] },
      ],
    },
    art: 'A small grey tank model turning the corner of a ruined cardboard street, just as a red-tipped shell arrives from the opposite side, seen from above',
  },
  {
    id: 'casemate-obus-sous-le-coude', pool: 'casemate', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Un pot d’avance', en: 'One Pot Ahead' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 2 }, { op: 'draw', n: 1 }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 2 }, { op: 'draw', n: 2 }] } }] },
    art: 'An unopened glass pot of bright yellow paint waiting on a small shelf labeled only by a strip of blank tape, brushes standing ready beside it',
  },
  {
    id: 'casemate-aligner-les-figurines', pool: 'casemate', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Aligner les figurines', en: 'Line Up the Minis' },
    cost: 1, target: 'none',
    effects: [{ op: 'tear', n: 1, to: 'foes' }, { op: 'status', id: 'visee', n: 4, to: 'self' }],
    up: { effects: [{ op: 'tear', n: 2, to: 'foes' }, { op: 'status', id: 'visee', n: 4, to: 'self' }] },
    art: 'A steel ruler pushing a row of unpainted plastic soldiers and vehicles into a perfectly straight line, tiny shavings scraped off along the metal edge',
  },

  // ─── Rares ──────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'casemate-grosse-piece', pool: 'casemate', rarity: 'rare', type: 'shot',
    name: { fr: 'Pièce maîtresse', en: 'Centerpiece' },
    flavor: { fr: 'Elle ne rentre dans aucune vitrine.', en: 'It does not fit in any display case.' },
    cost: 3, target: 'enemy',
    effects: [{ op: 'shot', dmg: 34, pen: 10, onKill: [{ op: 'energy', n: 1 }] }],
    up: { effects: [{ op: 'shot', dmg: 44, pen: 12, onKill: [{ op: 'energy', n: 1 }] }] },
    art: 'A colossal cannon barrel far too large for its tank destroyer model, propped on a pile of books, a cloud of cotton smoke filling the whole workshop',
  },
  {
    id: 'casemate-tube-en-laiton', pool: 'casemate', rarity: 'rare', type: 'system',
    name: { fr: 'Tube en laiton tourné', en: 'Turned Brass Barrel' },
    flavor: { fr: 'Vendu séparément, évidemment.', en: 'Sold separately, naturally.' },
    cost: 1, target: 'none',
    effects: [{ op: 'mod', mods: { pierceChance: 10, dmg: 4 } }],
    up: { effects: [{ op: 'mod', mods: { pierceChance: 10, dmg: 6 } }] },
    art: 'A polished brass gun barrel spinning on a miniature lathe, bright golden spirals of metal curling off the cutting tool, warm lamp reflections',
  },
  {
    id: 'casemate-longue-patience', pool: 'casemate', rarity: 'rare', type: 'system',
    name: { fr: 'Longue patience', en: 'The Long Game' },
    flavor: { fr: 'Six semaines pour une maquette. Il peut bien attendre un tour.', en: 'Six weeks per kit. It can wait one more turn.' },
    cost: 1, target: 'none',
    effects: [{
      op: 'power', hook: {
        on: 'turnStart', if: { k: 'counter', of: 'self:visee', gte: 5 },
        do: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }],
      },
    }],
    up: {
      effects: [{
        op: 'power', hook: {
          on: 'turnStart', if: { k: 'counter', of: 'self:visee', gte: 3 },
          do: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }],
        },
      }],
    },
    art: 'A dusty tank destroyer model on a shelf, cobwebs joining its gun to a stopped alarm clock, its headlights still glowing with quiet attention',
  },
  {
    id: 'casemate-un-seul-obus', pool: 'casemate', rarity: 'rare', type: 'shot',
    name: { fr: 'Tout dans le même', en: 'All in One' },
    cost: 'X', target: 'enemy',
    effects: [{ op: 'shot', dmg: { per: 15, of: 'x' }, pen: { base: 4, per: 2, of: 'x' } }],
    up: { effects: [{ op: 'shot', dmg: { per: 19, of: 'x' }, pen: { base: 5, per: 2, of: 'x' } }] },
    art: 'Several pots of yellow, red and orange paint pouring together into one giant hollow shell held by a clamp, colors swirling at the brim',
  },
  {
    id: 'casemate-silence-radio', pool: 'casemate', rarity: 'rare', type: 'maneuver',
    name: { fr: 'Silence radio', en: 'Radio Silence' },
    cost: 2, target: 'none', exhaust: true,
    effects: [
      { op: 'plating', n: 12, to: 'self' },
      { op: 'handPick', action: 'retain', n: 10, random: true },
      { op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 2 }] } },
    ],
    up: {
      effects: [
        { op: 'plating', n: 17, to: 'self' },
        { op: 'handPick', action: 'retain', n: 10, random: true },
        { op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 2 }] } },
      ],
    },
    art: 'A comical toy radio operator in a striped jumper, orange bobble hat and enormous headphones, finger pressed to its lips, unplugged cable dangling from a tiny scratch-built radio set',
  },
  {
    id: 'casemate-onde-de-choc', pool: 'casemate', rarity: 'rare', type: 'system',
    name: { fr: 'Onde de choc', en: 'Shockwave' },
    cost: 2, target: 'none',
    effects: [{ op: 'power', hook: { on: 'pierce', do: [{ op: 'damage', n: 4, to: 'foes' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'pierce', do: [{ op: 'damage', n: 6, to: 'foes' }] } }] },
    art: 'Circular ripples spreading across a green cutting mat from a single impact point, tossing small tank models, brushes and paint pots into the air',
  },
  {
    id: 'casemate-coup-de-foret', pool: 'casemate', rarity: 'rare', type: 'shot',
    name: { fr: 'Coup de foret', en: 'Drill Through' },
    flavor: { fr: 'Sans avant-trou. Les puristes ont pleuré.', en: 'No pilot hole. Purists wept.' },
    cost: 1, target: 'enemy', exhaust: true,
    effects: [{ op: 'shot', dmg: 18, pen: 8, mods: { force: 'pierce', ignorePlating: true } }],
    up: { effects: [{ op: 'shot', dmg: 25, pen: 8, mods: { force: 'pierce', ignorePlating: true } }] },
    art: 'A steel drill bit in a hand vise boring through the thick front of a tank model, long grey plastic curls spiraling out of the hole',
  },
  {
    id: 'casemate-tout-le-convoi', pool: 'casemate', rarity: 'rare', type: 'shot',
    name: { fr: 'Tout le convoi', en: 'The Whole Convoy' },
    cost: 2, target: 'none',
    effects: [{ op: 'shot', dmg: { base: 12, per: 3, of: 'enemies' }, pen: 7, to: 'foes' }],
    up: { effects: [{ op: 'shot', dmg: { base: 15, per: 4, of: 'enemies' }, pen: 8, to: 'foes' }] },
    art: 'A long column of small trucks and tank models on a winding cardboard road, every one of them bursting apart at once in cotton puffs',
  },
];

export default cards;
