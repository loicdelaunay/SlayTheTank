/**
 * Démonteur (char du génie) : 40 cartes. Axes de deck qui se croisent :
 *  - Arrachage : ouvrir les blindages, chaque point arraché rapporte 1 Pièce (règle du tank) ;
 *  - Pièces : les garder pour un gros coup (spendAllParts) ou les glisser une à une dans les cartes (spendParts) ;
 *  - Tourelles : Systèmes qui tirent seuls en fin de tour, à nourrir en Calibrage et en Puissance ;
 *  - Incendie : dégâts qui ignorent blindage et Renfort ;
 *  - Pannes utiles : accepter une Panne contre un effet fort, puis l'épuiser avec profit.
 */
import type { CardDef } from '../types.ts';

const cards: CardDef[] = [
  // ─── Départ ─────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'demonteur-tir', pool: 'demonteur', rarity: 'starter', type: 'shot',
    name: { fr: 'Tir de chantier', en: 'Worksite Shot' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 9, pen: 5 }],
    up: { effects: [{ op: 'shot', dmg: 12, pen: 6 }] },
    art: 'A boxy engineer tank model with a small crane firing its stubby cannon over a pile of plastic rubble, orange flash lighting the dust',
  },
  {
    id: 'demonteur-renfort', pool: 'demonteur', rarity: 'starter', type: 'maneuver',
    name: { fr: 'Tôle de récup', en: 'Salvaged Sheet' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 5, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 8, to: 'self' }] },
    art: 'A dented mismatched blue plastic panel being riveted onto a boxy tank model, old paint chips and leftover glue visible around its edges',
  },
  {
    id: 'demonteur-special-1', pool: 'demonteur', rarity: 'starter', type: 'shot',
    name: { fr: 'Coup de pince', en: 'Plier Pinch' },
    flavor: { fr: 'On tire d’abord. Ensuite on tire.', en: 'First you pull. Then you pull the trigger.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'tear', n: 2, to: 'target' }, { op: 'shot', dmg: 8, pen: 5 }],
    up: { effects: [{ op: 'tear', n: 3, to: 'target' }, { op: 'shot', dmg: 11, pen: 5 }] },
    art: 'Red-handled pliers ripping a riveted armor plate off the front of a plastic tank model, stretched glue strings and broken rivets flying',
  },
  {
    id: 'demonteur-special-2', pool: 'demonteur', rarity: 'starter', type: 'maneuver',
    name: { fr: 'Rafistolage', en: 'Patch Job' },
    flavor: { fr: 'C’est solide. Ne vous appuyez pas dessus.', en: 'It is solid. Just do not lean on it.' },
    cost: 1, target: 'none',
    effects: [
      { op: 'plating', n: 6, to: 'self' },
      { op: 'spendParts', n: 1, then: [{ op: 'plating', n: 4, to: 'self' }, { op: 'draw', n: 1 }] },
    ],
    up: {
      effects: [
        { op: 'plating', n: 8, to: 'self' },
        { op: 'spendParts', n: 1, then: [{ op: 'plating', n: 6, to: 'self' }, { op: 'draw', n: 1 }] },
      ],
    },
    art: 'A tank turret held together by a patchwork of odd plastic scraps, brass wire stitches and one bent paperclip, a glue tube resting beside it',
  },

  // ─── Communes ───────────────────────────────────────────────────────────────────────────────────
  {
    id: 'demonteur-obus-devisseur', pool: 'demonteur', rarity: 'common', type: 'shot',
    name: { fr: 'Obus dévisseur', en: 'Unscrewing Shell' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 12, pen: 5, mods: { tearOnRicochet: 1 } }],
    up: { effects: [{ op: 'shot', dmg: 14, pen: 5, mods: { tearOnRicochet: 2 } }] },
    art: 'A brass shell whose tip is a spiral drill thread, spinning against a grey armor plate and pulling three tiny screws out of it',
  },
  {
    id: 'demonteur-pied-de-biche', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Pied-de-biche', en: 'Crowbar' },
    flavor: { fr: 'La clé universelle.', en: 'The universal key.' },
    cost: 1, target: 'enemy',
    effects: [
      { op: 'tear', n: 3, to: 'target' },
      { op: 'if', c: { k: 'counter', of: 'targetArmor', lte: 0 }, then: [{ op: 'damage', n: 10, to: 'target' }] },
    ],
    up: {
      effects: [
        { op: 'tear', n: 4, to: 'target' },
        { op: 'if', c: { k: 'counter', of: 'targetArmor', lte: 0 }, then: [{ op: 'damage', n: 14, to: 'target' }] },
      ],
    },
    art: 'A miniature steel crowbar wedged under the edge of a thick plastic hatch on a tank model, the hatch popping open with a white stress crack',
  },
  {
    id: 'demonteur-boulon-de-fronde', pool: 'demonteur', rarity: 'common', type: 'shot',
    name: { fr: 'Boulon de fronde', en: 'Slingshot Bolt' },
    cost: 0, target: 'enemy',
    effects: [
      { op: 'shot', dmg: 5, pen: 5 },
      { op: 'spendParts', n: 1, then: [{ op: 'shot', dmg: 6, pen: 6 }] },
    ],
    up: {
      effects: [
        { op: 'shot', dmg: 6, pen: 5 },
        { op: 'spendParts', n: 1, then: [{ op: 'shot', dmg: 9, pen: 6 }] },
      ],
    },
    art: 'A slingshot made from a forked sprue and a rubber band, stretched back with a shiny hex bolt ready to launch, mounted on a tank turret',
  },
  {
    id: 'demonteur-fer-trop-chaud', pool: 'demonteur', rarity: 'common', type: 'shot',
    name: { fr: 'Fer trop chaud', en: 'Overheated Iron' },
    flavor: { fr: 'Le plastique fond à 80 degrés. Le fer est à 400.', en: 'Plastic melts at 80 degrees. The iron runs at 400.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 8, pen: 5 }, { op: 'status', id: 'incendie', n: 3, to: 'target' }],
    up: { effects: [{ op: 'shot', dmg: 11, pen: 5 }, { op: 'status', id: 'incendie', n: 4, to: 'target' }] },
    art: 'A glowing orange soldering iron tip pressed into the side of a plastic tank model, melting a drooping bubbling hole with a wisp of black smoke',
  },
  {
    id: 'demonteur-rafale-de-rivets', pool: 'demonteur', rarity: 'common', type: 'shot',
    name: { fr: 'Rafale de rivets', en: 'Rivet Burst' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 5, pen: 4, hits: 3 }],
    up: { effects: [{ op: 'shot', dmg: 5, pen: 4, hits: 4 }] },
    art: 'A handheld rivet gun spitting a tight line of round-headed copper rivets, the rivets lined up in mid-air with short motion streaks',
  },
  {
    id: 'demonteur-obus-lime-main', pool: 'demonteur', rarity: 'common', type: 'shot',
    name: { fr: 'Obus limé main', en: 'Hand-Filed Shell' },
    flavor: { fr: 'Tolérance : à peu près.', en: 'Tolerance: roughly.' },
    cost: 2, target: 'enemy',
    effects: [
      { op: 'spendParts', n: 2, then: [{ op: 'status', id: 'visee', n: 4, to: 'self' }] },
      { op: 'shot', dmg: 22, pen: 5 },
    ],
    up: {
      effects: [
        { op: 'spendParts', n: 2, then: [{ op: 'status', id: 'visee', n: 5, to: 'self' }] },
        { op: 'shot', dmg: 28, pen: 5 },
      ],
    },
    art: 'A large brass shell clamped in a small bench vise while a steel needle file sharpens its tip, golden filings piling up underneath',
  },
  {
    id: 'demonteur-obus-ramasseur', pool: 'demonteur', rarity: 'common', type: 'shot',
    name: { fr: 'Obus ramasseur', en: 'Scavenger Shell' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 11, pen: 6, onPierce: [{ op: 'parts', n: 1 }] }],
    up: { effects: [{ op: 'shot', dmg: 14, pen: 6, onPierce: [{ op: 'parts', n: 2 }] }] },
    art: 'A brass shell with a small horseshoe magnet strapped to its nose, trailing a cloud of nuts, springs and washers through the air',
  },
  {
    id: 'demonteur-bain-de-decapant', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Bain de décapant', en: 'Paint-Stripper Bath' },
    flavor: { fr: 'Aérer la pièce. Évacuer la pièce.', en: 'Ventilate the room. Leave the room.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'tear', n: 1, to: 'target' }, { op: 'status', id: 'incendie', n: 5, to: 'target' }],
    up: { effects: [{ op: 'tear', n: 2, to: 'target' }, { op: 'status', id: 'incendie', n: 6, to: 'target' }] },
    art: 'A plastic tank model half sunk in a glass tray of fizzing amber liquid, its paint peeling off in long wrinkled strips, bubbles rising',
  },
  {
    id: 'demonteur-caisse-de-vrac', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Caisse de vrac', en: 'Bulk Crate' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 7, to: 'self' }, { op: 'parts', n: 2 }],
    up: { effects: [{ op: 'plating', n: 9, to: 'self' }, { op: 'parts', n: 3 }] },
    art: 'An open wooden crate overflowing with mixed plastic wheels, gears, hatches and springs, strapped as a barrier to the front of a boxy tank model',
  },
  {
    id: 'demonteur-fouille-du-bac', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Fouille du bac', en: 'Parts-Bin Dig' },
    flavor: { fr: 'La pièce cherchée est toujours au fond.', en: 'The part you want is always at the bottom.' },
    cost: 1, target: 'none',
    effects: [{ op: 'draw', n: 2 }, { op: 'parts', n: 2 }],
    up: { effects: [{ op: 'draw', n: 2 }, { op: 'parts', n: 4 }] },
    art: 'A hand of steel tweezers digging deep into a transparent plastic drawer full of tiny spare tank parts, lifting out one shiny brass cog',
  },
  {
    id: 'demonteur-pansement-de-ruban', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Pansement de ruban', en: 'Tape Bandage' },
    cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'plating', n: 8, to: 'self' }, { op: 'status', id: 'reparation', n: 1, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 10, to: 'self' }, { op: 'status', id: 'reparation', n: 2, to: 'self' }] },
    art: 'A cracked tank gun barrel wrapped like a sprained wrist in crisp white adhesive tape, a tiny safety pin closing the bandage',
  },
  {
    id: 'demonteur-tourelle-de-poche', pool: 'demonteur', rarity: 'common', type: 'system',
    name: { fr: 'Tourelle de poche', en: 'Pocket Turret' },
    flavor: { fr: 'Fournie sans interrupteur.', en: 'Off switch not included.' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'shot', dmg: 6, pen: 5, to: 'randomFoe' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'shot', dmg: 8, pen: 6, to: 'randomFoe' }] } }] },
    art: 'A tiny automatic gun turret built from a bottle cap and a ballpoint pen spring, standing on three matchstick legs, its thin barrel smoking',
  },
  {
    id: 'demonteur-court-circuit', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Court-circuit utile', en: 'Handy Short Circuit' },
    flavor: { fr: 'Ça marche mieux depuis que ça fume.', en: 'It works better now that it smokes.' },
    // S'épuise : rejouable, elle bouclerait à l'infini avec deux cartes de pioche.
    cost: 0, target: 'none', exhaust: true,
    effects: [{ op: 'energy', n: 2 }, { op: 'draw', n: 1 }, { op: 'addCard', card: 'malus-eclat', n: 2, where: 'discard' }],
    up: { effects: [{ op: 'energy', n: 2 }, { op: 'draw', n: 3 }, { op: 'addCard', card: 'malus-eclat', n: 2, where: 'discard' }] },
    art: 'Two bare copper wires touching above a small battery taped to a tank model engine deck, a fat blue electric spark jumping between them',
  },
  {
    id: 'demonteur-bac-de-recyclage', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Bac de recyclage', en: 'Recycling Bin' },
    cost: 0, target: 'none',
    effects: [{ op: 'handPick', action: 'exhaust', n: 1 }, { op: 'parts', n: 2 }],
    up: { effects: [{ op: 'handPick', action: 'exhaust', n: 1 }, { op: 'parts', n: 3 }] },
    art: 'A small green bin filled with crushed plastic tank hulls and snapped sprue frames, a broken turret being dropped in from above',
  },
  {
    id: 'demonteur-bache-d-atelier', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Bâche d’atelier', en: 'Workshop Tarp' },
    flavor: { fr: 'Ce qu’elle cache est encore pire.', en: 'What is under it is worse.' },
    cost: 1, target: 'none',
    effects: [
      { op: 'plating', n: 8, to: 'self' },
      { op: 'if', c: { k: 'counter', of: 'parts', gte: 3 }, then: [{ op: 'plating', n: 3, to: 'self' }] },
    ],
    up: {
      effects: [
        { op: 'plating', n: 10, to: 'self' },
        { op: 'if', c: { k: 'counter', of: 'parts', gte: 3 }, then: [{ op: 'plating', n: 4, to: 'self' }] },
      ],
    },
    art: 'A paint-splattered canvas tarp draped over a lumpy tank model and a hoard of spare parts, tied down with string, one wheel peeking out',
  },
  {
    id: 'demonteur-coup-de-main', pool: 'demonteur', rarity: 'common', type: 'maneuver',
    name: { fr: 'Coup de main', en: 'Helping Hand' },
    cost: 1, target: 'ally',
    effects: [
      { op: 'plating', n: 7, to: 'target' },
      { op: 'spendParts', n: 1, then: [{ op: 'armor', n: 2, to: 'target', dur: 'turn' }] },
    ],
    up: {
      effects: [
        { op: 'plating', n: 9, to: 'target' },
        { op: 'spendParts', n: 1, then: [{ op: 'armor', n: 3, to: 'target', dur: 'turn' }] },
      ],
    },
    art: 'The crane arm of an engineer tank model holding a fresh armor plate against the damaged side of a neighboring tank model, seen from behind',
  },

  // ─── Peu communes ───────────────────────────────────────────────────────────────────────────────
  {
    id: 'demonteur-tourelle-chalumeau', pool: 'demonteur', rarity: 'uncommon', type: 'system',
    name: { fr: 'Tourelle-chalumeau', en: 'Torch Turret' },
    flavor: { fr: 'Aussi pour les crèmes brûlées.', en: 'Also does crème brûlée.' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'status', id: 'incendie', n: 2, to: 'randomFoe' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'status', id: 'incendie', n: 3, to: 'randomFoe' }] } }] },
    art: 'A miniature turret made from a brass blowtorch nozzle and a small red gas canister, breathing a sharp blue and orange flame sideways',
  },
  {
    id: 'demonteur-tapis-roulant', pool: 'demonteur', rarity: 'uncommon', type: 'system',
    name: { fr: 'Tapis roulant', en: 'Conveyor Belt' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnStart', do: [{ op: 'parts', n: 3 }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnStart', do: [{ op: 'parts', n: 4 }] } }] },
    art: 'A conveyor belt made from a spare rubber tank track running on cotton spools, carrying a neat row of small plastic cogs and wheels',
  },
  {
    id: 'demonteur-aimant-de-recup', pool: 'demonteur', rarity: 'uncommon', type: 'system',
    name: { fr: 'Aimant de récup', en: 'Salvage Magnet' },
    flavor: { fr: 'N’attire pas le plastique. Personne ne lui a dit.', en: 'Does not attract plastic. Nobody told it.' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'tear', do: [{ op: 'plating', n: { per: 3, of: 'x' }, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'tear', do: [{ op: 'plating', n: { per: 4, of: 'x' }, to: 'self' }] } }] },
    art: 'A big red horseshoe magnet hanging from a model crane, armor plates and screws leaping off the ground and sticking to it in clumps',
  },
  {
    id: 'demonteur-banc-de-reglage', pool: 'demonteur', rarity: 'uncommon', type: 'system',
    name: { fr: 'Banc de réglage', en: 'Tuning Bench' },
    cost: 1, target: 'none',
    effects: [
      { op: 'status', id: 'calibrage', n: 1, to: 'self' },
      { op: 'spendParts', n: 2, then: [{ op: 'status', id: 'puissance', n: 2, to: 'self' }] },
    ],
    up: {
      effects: [
        { op: 'status', id: 'calibrage', n: 2, to: 'self' },
        { op: 'spendParts', n: 2, then: [{ op: 'status', id: 'puissance', n: 3, to: 'self' }] },
      ],
    },
    art: 'A tank gun barrel mounted on a small wooden test stand with brass calipers, a spring gauge and a magnifying glass aimed along its length',
  },
  {
    id: 'demonteur-garantie-expiree', pool: 'demonteur', rarity: 'uncommon', type: 'system',
    name: { fr: 'Garantie expirée', en: 'Void Warranty' },
    flavor: { fr: 'Depuis l’ouverture de la boîte.', en: 'Since the box was opened.' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'exhausted', do: [{ op: 'parts', n: 1 }, { op: 'plating', n: 3, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'exhausted', do: [{ op: 'parts', n: 2 }, { op: 'plating', n: 4, to: 'self' }] } }] },
    art: 'A torn round wax seal on a ripped-open cardboard kit box, loose tank parts and springs spilling out through the broken lid',
  },
  {
    id: 'demonteur-scie-a-ruban', pool: 'demonteur', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Scie à ruban', en: 'Band Saw' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 5, pen: 5, hits: 4, mods: { tearOnPierce: 1 } }],
    up: { effects: [{ op: 'shot', dmg: 5, pen: 5, hits: 5, mods: { tearOnPierce: 1 } }] },
    art: 'A toothed steel saw blade cutting deep into the turret of a plastic tank model, a fountain of grey plastic shavings spraying out behind',
  },
  {
    id: 'demonteur-allumette-longue', pool: 'demonteur', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Allumette longue', en: 'Long Match' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 8, per: 2, of: 'target:incendie', max: 24 }, pen: 6 }],
    up: { effects: [{ op: 'shot', dmg: { base: 11, per: 2, of: 'target:incendie', max: 35 }, pen: 7 }] },
    art: 'A giant burning wooden match held like a lance by a small tank model, its bright flame reaching toward a puddle of spilled thinner',
  },
  {
    id: 'demonteur-canon-a-boulons', pool: 'demonteur', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Canon à boulons', en: 'Bolt Cannon' },
    flavor: { fr: 'Calibre : tout ce qui rentre.', en: 'Caliber: whatever fits.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'spendAllParts', then: [{ op: 'shot', dmg: { base: 8, per: 3, of: 'x' }, pen: 6 }] }],
    up: { effects: [{ op: 'spendAllParts', then: [{ op: 'shot', dmg: { base: 10, per: 4, of: 'x' }, pen: 7 }] }] },
    art: 'A wide funnel-shaped cannon on a tank model blasting out a dense cone of nuts, bolts, gears and washers, seen from the front quarter',
  },
  {
    id: 'demonteur-trophee-demonte', pool: 'demonteur', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Trophée démonté', en: 'Dismantled Trophy' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 9, per: 1, of: 'tornThisCombat', max: 22 }, pen: 6 }],
    up: { effects: [{ op: 'shot', dmg: { base: 12, per: 1, of: 'tornThisCombat', max: 30 }, pen: 7 }] },
    art: 'A tank turret mounted on a varnished wooden wall plaque like a hunting trophy, surrounded by a garland of torn-off armor plates on string',
  },
  {
    id: 'demonteur-troc-de-pieces', pool: 'demonteur', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Troc de pièces', en: 'Parts Swap' },
    flavor: { fr: 'Deux chenilles contre un moteur. Honnête.', en: 'Two tracks for one engine. Fair enough.' },
    cost: 0, target: 'none', exhaust: true,
    effects: [{ op: 'draw', n: 1 }, { op: 'spendParts', n: 3, then: [{ op: 'energy', n: 2 }] }],
    up: { effects: [{ op: 'draw', n: 2 }, { op: 'spendParts', n: 3, then: [{ op: 'energy', n: 2 }] }] },
    art: 'Two hands above a workbench trading a handful of small plastic cogs for one full jar of golden yellow paint, seen from the side',
  },
  {
    id: 'demonteur-bourrage-de-papier', pool: 'demonteur', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Bourrage de papier', en: 'Paper Stuffing' },
    flavor: { fr: 'Le journal d’hier arrête les obus d’aujourd’hui.', en: 'Yesterday’s paper stops today’s shells.' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 13, to: 'self' }, { op: 'addCard', card: 'malus-bavure', where: 'draw' }],
    up: { effects: [{ op: 'plating', n: 18, to: 'self' }, { op: 'addCard', card: 'malus-bavure', where: 'draw' }] },
    art: 'A hollow open tank hull stuffed to bursting with crumpled brown wrapping paper, wads squeezing out of every hatch and dripping with white glue',
  },
  {
    id: 'demonteur-demontage-a-chaud', pool: 'demonteur', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Démontage à chaud', en: 'Hot Teardown' },
    cost: 1, target: 'enemy',
    effects: [
      { op: 'tear', n: 3, to: 'target' },
      { op: 'status', id: 'incendie', n: { base: 1, per: 1, of: 'tornThisTurn', max: 8 }, to: 'target' },
    ],
    up: {
      effects: [
        { op: 'tear', n: 4, to: 'target' },
        { op: 'status', id: 'incendie', n: { base: 2, per: 1, of: 'tornThisTurn', max: 10 }, to: 'target' },
      ],
    },
    art: 'Tweezers pulling a softened red-hot armor plate off a tank model while a heat gun glows behind, molten plastic stretching like melted cheese',
  },

  // ─── Rares ──────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'demonteur-batterie-sur-ressorts', pool: 'demonteur', rarity: 'rare', type: 'system',
    name: { fr: 'Batterie sur ressorts', en: 'Spring-Loaded Battery' },
    flavor: { fr: 'Les voisins ont déménagé.', en: 'The neighbors moved out.' },
    cost: 2, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'shot', dmg: 6, pen: 6, hits: 2, to: 'randomFoe' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'shot', dmg: 6, pen: 6, hits: 3, to: 'randomFoe' }] } }] },
    art: 'Three improvised gun turrets bouncing on coil springs along a wooden rail, all firing in different directions, brass casings raining onto the bench',
  },
  {
    id: 'demonteur-reflexe-d-atelier', pool: 'demonteur', rarity: 'rare', type: 'system',
    name: { fr: 'Réflexe d’atelier', en: 'Workshop Reflex' },
    cost: 2, target: 'none',
    effects: [{ op: 'power', hook: { on: 'tear', do: [{ op: 'damage', n: { per: 4, of: 'x' }, to: 'randomFoe' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'tear', do: [{ op: 'damage', n: { per: 5, of: 'x' }, to: 'randomFoe' }] } }] },
    art: 'A torn armor plate ricocheting off a spring-loaded wrench and flying straight into the side of another small tank, motion arcs drawn by sparks',
  },
  {
    id: 'demonteur-moteur-deux-temps', pool: 'demonteur', rarity: 'rare', type: 'system',
    name: { fr: 'Moteur à deux temps', en: 'Two-Stroke Engine' },
    flavor: { fr: 'Premier temps, il tousse. Deuxième temps, aussi.', en: 'First stroke, it coughs. Second stroke, likewise.' },
    cost: 1, target: 'none',
    effects: [{
      op: 'power',
      hook: { on: 'turnStart', do: [{ op: 'spendParts', n: 2, then: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }] }] },
    }],
    up: {
      effects: [{
        op: 'power',
        hook: { on: 'turnStart', do: [{ op: 'spendParts', n: 1, then: [{ op: 'energy', n: 1 }, { op: 'draw', n: 1 }] }] },
      }],
    },
    art: 'A small ramshackle engine built from a tin can, brass tubes and a rubber band belt, shaking on a tank deck and puffing blue smoke rings',
  },
  {
    id: 'demonteur-etincelle-contagieuse', pool: 'demonteur', rarity: 'rare', type: 'system',
    name: { fr: 'Étincelle contagieuse', en: 'Contagious Spark' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'pierce', perTurn: 4, do: [{ op: 'status', id: 'incendie', n: 2, to: 'target' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'pierce', perTurn: 8, do: [{ op: 'status', id: 'incendie', n: 2, to: 'target' }] } }] },
    art: 'One bright orange spark leaping along a chain of small plastic tank models, each touched tank already smoldering with a tiny cotton flame',
  },
  {
    id: 'demonteur-grappe-vide', pool: 'demonteur', rarity: 'rare', type: 'shot',
    name: { fr: 'Grappe vide', en: 'Empty Sprue' },
    flavor: { fr: 'Quand il ne reste rien, il reste la grappe.', en: 'When nothing is left, there is still the frame.' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'spendAllParts', then: [{ op: 'shot', dmg: 5, pen: 6, hits: { base: 2, per: 1, of: 'x', max: 10 } }] }],
    up: { effects: [{ op: 'spendAllParts', then: [{ op: 'shot', dmg: 7, pen: 6, hits: { base: 2, per: 1, of: 'x', max: 10 } }] }] },
    art: 'A bare plastic sprue frame spinning like a catapult and flinging its last dozen small pointed parts forward in a spreading volley',
  },
  {
    id: 'demonteur-desossage-integral', pool: 'demonteur', rarity: 'rare', type: 'shot',
    name: { fr: 'Désossage intégral', en: 'Full Strip-Down' },
    flavor: { fr: 'Le remontage est en option.', en: 'Reassembly sold separately.' },
    cost: 2, target: 'enemy', exhaust: true,
    effects: [{ op: 'tear', n: { per: 1, of: 'targetArmor' }, to: 'target' }, { op: 'shot', dmg: 20, pen: 7 }],
    up: { effects: [{ op: 'tear', n: { per: 1, of: 'targetArmor' }, to: 'target' }, { op: 'shot', dmg: 28, pen: 7 }] },
    art: 'Exploded view of a tank model with every armor plate, wheel and hatch floating apart in neat layers around a bare skeletal frame, dark background',
  },
  {
    id: 'demonteur-boite-a-moitie-vide', pool: 'demonteur', rarity: 'rare', type: 'maneuver',
    name: { fr: 'Boîte à moitié vide', en: 'Half-Empty Kit' },
    flavor: { fr: 'L’optimiste y voit une maquette inédite.', en: 'An optimist sees a one-of-a-kind build.' },
    cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'discover', pool: 'demonteur', type: 'system', free: true }],
    up: { cost: 0 },
    art: 'A half-empty cardboard model kit box seen from above, glowing warmly inside, with an improbable little machine assembled from its leftover parts',
  },
  {
    id: 'demonteur-refection-totale', pool: 'demonteur', rarity: 'rare', type: 'maneuver',
    name: { fr: 'Réfection totale', en: 'Full Refit' },
    cost: 1, target: 'none', exhaust: true,
    effects: [
      { op: 'cleanse', to: 'self' },
      {
        op: 'spendAllParts',
        then: [
          { op: 'heal', n: { base: 4, per: 1, of: 'x', max: 16 }, to: 'self' },
          { op: 'plating', n: { base: 4, per: 1, of: 'x' }, to: 'self' },
        ],
      },
    ],
    up: {
      effects: [
        { op: 'cleanse', to: 'self' },
        {
          op: 'spendAllParts',
          then: [
            { op: 'heal', n: { base: 6, per: 1, of: 'x', max: 22 }, to: 'self' },
            { op: 'plating', n: { base: 6, per: 2, of: 'x' }, to: 'self' },
          ],
        },
      ],
    },
    art: 'A battered tank model half repainted in glossy fresh paint, the other half still rusty and scratched, paintbrush gliding along the dividing line',
  },
];

export default cards;
