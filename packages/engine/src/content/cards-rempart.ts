/**
 * Rempart (char lourd) : 40 cartes. Axes de deck qui se croisent :
 *  - Blindage et renvoi : épaissir l'Avant, faire ricocher, punir le tireur ;
 *  - Renfort converti en tir : garder le Renfort d'un tour à l'autre, puis l'envoyer dans la cible ;
 *  - Postures : effets différents en `face` et en `mobile` ;
 *  - Escorte : protéger un allié (soi-même en solo).
 * Rappel des durées : `fumigene` et `blocage` perdent 1 au début du tour suivant, après avoir servi. 1 suffit donc pour un tour ennemi.
 */
import type { CardDef } from '../types.ts';

const cards: CardDef[] = [
  // ─── Départ ─────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'rempart-tir', pool: 'rempart', rarity: 'starter', type: 'shot',
    name: { fr: 'Tir lourd', en: 'Heavy Shot' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 9, pen: 5 }],
    up: { effects: [{ op: 'shot', dmg: 12, pen: 6 }] },
    art: 'A chunky heavy tank model firing, seen from the front quarter, cotton-wool muzzle blast lit orange, one short fat brass shell leaving the barrel, green cutting mat below',
  },
  {
    id: 'rempart-renfort', pool: 'rempart', rarity: 'starter', type: 'maneuver',
    name: { fr: 'Plaque rapportée', en: 'Bolt-On Plate' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 5, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 8, to: 'self' }] },
    art: 'Steel tweezers lowering one thick grey plastic armor plate with molded bolt heads onto the hull of a heavy tank model, a thread of glue stretching between them',
  },
  {
    id: 'rempart-special-1', pool: 'rempart', rarity: 'starter', type: 'maneuver',
    name: { fr: 'Caler la caisse', en: 'Brace the Hull' },
    flavor: { fr: 'Un coup de carton plié, et plus rien ne bouge.', en: 'One bit of folded card and nothing moves again.' },
    cost: 1, target: 'none',
    // Compense l'usure des ricochets : c'est la carte qui entretient le Renvoi.
    effects: [{ op: 'armor', n: 1, to: 'self', dur: 'combat' }, { op: 'plating', n: 3, to: 'self' }],
    up: { effects: [{ op: 'armor', n: 1, to: 'self', dur: 'combat' }, { op: 'plating', n: 6, to: 'self' }] },
    art: 'A heavy tank model tilted nose-up on two folded cardboard wedges, its thick sloped front plate facing the viewer and catching a hard white lamp highlight',
  },
  {
    id: 'rempart-special-2', pool: 'rempart', rarity: 'starter', type: 'shot',
    name: { fr: 'Coup de glacis', en: 'Glacis Slam' },
    flavor: { fr: 'La plaque avant n’est pas décorative.', en: 'The front plate is not a decoration.' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 6, per: 1, of: 'armor' }, pen: 7 }],
    up: { effects: [{ op: 'shot', dmg: { base: 10, per: 1, of: 'armor' }, pen: 8 }] },
    art: 'The massive sloped nose of a heavy tank model smashing into a small resin truck, grey plastic splinters and flakes of paint bursting outward from the contact point',
  },

  // ─── Communes ───────────────────────────────────────────────────────────────────────────────────
  {
    id: 'rempart-tir-amorti', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Tir amorti', en: 'Cushioned Shot' },
    flavor: { fr: 'Raté, mais avec méthode.', en: 'A miss, but a methodical one.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 10, pen: 5, onRicochet: [{ op: 'plating', n: 6, to: 'self' }] }],
    up: { effects: [{ op: 'shot', dmg: 13, pen: 5, onRicochet: [{ op: 'plating', n: 9, to: 'self' }] }] },
    art: 'A brass shell bouncing off a steel ruler and sinking into a thick yellow foam sponge, the foam deeply dented, tiny crumbs of foam flying up',
  },
  {
    id: 'rempart-bord-de-tole', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Bord de tôle', en: 'Sheared Edge' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 8, pen: 6 }, { op: 'armor', n: 1, to: 'self', dur: 'turn' }],
    up: { effects: [{ op: 'shot', dmg: 10, pen: 7 }, { op: 'armor', n: 2, to: 'self', dur: 'turn' }] },
    art: 'Close-up of a freshly cut sheet of thin brass on a cutting mat, its razor-sharp bright edge glinting, curled metal shaving beside heavy tin snips',
  },
  {
    id: 'rempart-canon-court', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Canon court', en: 'Stub Cannon' },
    flavor: { fr: 'La notice parlait d’une rallonge.', en: 'The manual did mention an extension.' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: 21, pen: 6 }],
    up: { effects: [{ op: 'shot', dmg: 27, pen: 7 }] },
    art: 'A very short, very wide plastic gun barrel sticking out of a rounded tank turret, seen almost head-on, its huge dark bore filled with an orange glow',
  },
  {
    id: 'rempart-tir-en-roulant', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Tir en roulant', en: 'Rolling Fire' },
    cost: 1, target: 'enemy',
    effects: [
      { op: 'shot', dmg: 9, pen: 5 },
      { op: 'if', c: { k: 'stance', is: 'mobile' }, then: [{ op: 'draw', n: 1 }], else: [{ op: 'plating', n: 4, to: 'self' }] },
    ],
    up: {
      effects: [
        { op: 'shot', dmg: 12, pen: 5 },
        { op: 'if', c: { k: 'stance', is: 'mobile' }, then: [{ op: 'draw', n: 1 }], else: [{ op: 'plating', n: 6, to: 'self' }] },
      ],
    },
    art: 'A heavy tank model rolling fast across a cutting mat while firing sideways, wheels blurred, a trail of scattered gravel ballast and cotton smoke behind it',
  },
  {
    id: 'rempart-pare-chocs', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Pare-chocs', en: 'Bumper Shove' },
    flavor: { fr: 'Aucun obus n’a été blessé pendant cette manœuvre.', en: 'No shells were harmed in this maneuver.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'damage', n: { base: 5, per: 0.5, of: 'plating' }, to: 'target' }],
    up: { effects: [{ op: 'damage', n: { base: 8, per: 0.5, of: 'plating' }, to: 'target' }] },
    art: 'A heavy tank model with a wooden ice-cream stick strapped across its nose as a bumper, shoving a smaller plastic tank model off the edge of a workbench',
  },
  {
    id: 'rempart-crever-optique', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Crever l’optique', en: 'Crack the Optics' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 8, pen: 6, onPierce: [{ op: 'status', id: 'aveugle', n: 1, to: 'target' }] }],
    up: { effects: [{ op: 'shot', dmg: 11, pen: 6, onPierce: [{ op: 'status', id: 'aveugle', n: 2, to: 'target' }] }] },
    art: 'Macro view of a tiny round glass periscope lens on a model tank turret, shattered in a spiderweb pattern, one shard falling, blue reflections in the glass',
  },
  {
    id: 'rempart-contrepoids', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Contrepoids', en: 'Counterweight' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 6, per: 0.5, of: 'plating' }, pen: 6 }],
    up: { effects: [{ op: 'shot', dmg: { base: 9, per: 0.5, of: 'plating' }, pen: 7 }] },
    art: 'A stack of lead fishing weights and steel nuts taped to the back of a tank turret, tipping the plastic model backward so its gun points up',
  },
  {
    id: 'rempart-riposte', pool: 'rempart', rarity: 'common', type: 'shot',
    name: { fr: 'Tir de riposte', en: 'Riposte Round' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 9, per: 2, of: 'self:reactif', max: 23 }, pen: 5 }],
    up: { effects: [{ op: 'shot', dmg: { base: 12, per: 2, of: 'self:reactif', max: 32 }, pen: 6 }] },
    art: 'Two brass shells colliding nose to nose in mid-air above a cutting mat, bright spark at the contact point, both shell tips crumpling, thin wire motion trails',
  },
  {
    id: 'rempart-double-epaisseur', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Double épaisseur', en: 'Double Ply' },
    flavor: { fr: 'Deux fois plus de plastique, deux fois plus de confiance.', en: 'Twice the plastic, twice the confidence.' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 8, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 11, to: 'self' }] },
    art: 'Two thick plastic card sheets, one white and one grey, being glued together under a small orange spring clamp, glue squeezing out along the seam',
  },
  {
    id: 'rempart-cale-en-carton', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Cale en carton', en: 'Cardboard Shim' },
    cost: 0, target: 'none',
    effects: [{ op: 'armor', n: 1, to: 'self', dur: 'turn' }, { op: 'plating', n: 3, to: 'self' }],
    up: { effects: [{ op: 'armor', n: 2, to: 'self', dur: 'turn' }, { op: 'plating', n: 4, to: 'self' }] },
    art: 'A small folded square of brown corrugated cardboard wedged under one plastic tank track, seen at bench level, the tank wheels resting heavily on it',
  },
  {
    id: 'rempart-demi-tour', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Demi-tour sur place', en: 'Pivot in Place' },
    flavor: { fr: 'Quarante tonnes à l’échelle, cent grammes sur la balance.', en: 'Forty tons to scale, four ounces on the scales.' },
    cost: 1, target: 'none',
    effects: [
      { op: 'plating', n: 6, to: 'self' },
      {
        op: 'if', c: { k: 'stance', is: 'face' },
        then: [{ op: 'stance', is: 'mobile' }, { op: 'draw', n: 2 }],
        else: [{ op: 'stance', is: 'face' }, { op: 'plating', n: 4, to: 'self' }],
      },
    ],
    up: {
      effects: [
        { op: 'plating', n: 8, to: 'self' },
        {
          op: 'if', c: { k: 'stance', is: 'face' },
          then: [{ op: 'stance', is: 'mobile' }, { op: 'draw', n: 2 }],
          else: [{ op: 'stance', is: 'face' }, { op: 'plating', n: 6, to: 'self' }],
        },
      ],
    },
    art: 'Top-down view of a heavy tank model spinning on the spot, its tracks leaving a perfect dark circle scraped into the green cutting mat, gravel thrown outward',
  },
  {
    id: 'rempart-epaule-contre-epaule', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Épaule contre épaule', en: 'Side by Side' },
    cost: 1, target: 'ally',
    effects: [{ op: 'plating', n: 5, to: 'target' }, { op: 'plating', n: 3, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 7, to: 'target' }, { op: 'plating', n: 5, to: 'self' }] },
    art: 'A big heavy tank model and a small light tank model parked tightly side by side, hulls touching, sharing one large plastic plate leaned in front of both',
  },
  {
    id: 'rempart-mastic-epoxy', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Mastic époxy', en: 'Epoxy Putty' },
    flavor: { fr: 'Prise en cinq minutes. Regrets en vingt-quatre heures.', en: 'Sets in five minutes. Regrets in twenty-four hours.' },
    cost: 1, target: 'none', exhaust: true,
    effects: [{ op: 'armor', n: 1, to: 'self', dur: 'combat' }, { op: 'plating', n: 3, to: 'self' }],
    up: { effects: [{ op: 'armor', n: 2, to: 'self', dur: 'combat' }, { op: 'plating', n: 3, to: 'self' }] },
    art: 'A blue and yellow roll of two-part modeling putty, half kneaded into a green lump, with a metal spatula smoothing a patch over a dented plastic hull',
  },
  {
    id: 'rempart-jupes-laterales', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Jupes latérales', en: 'Side Skirts' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 4, to: 'self' }, { op: 'status', id: 'reactif', n: 2, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 6, to: 'self' }, { op: 'status', id: 'reactif', n: 3, to: 'self' }] },
    art: 'Side view of a tank model with a row of thin photo-etched brass skirt panels covering its wheels, one panel bent loose and held by tweezers',
  },
  {
    id: 'rempart-coup-d-oeil', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Coup d’œil par la fente', en: 'Peek Through the Slit' },
    cost: 1, target: 'none',
    effects: [{ op: 'draw', n: 2 }, { op: 'armor', n: 1, to: 'self', dur: 'turn' }],
    up: { effects: [{ op: 'draw', n: 3 }, { op: 'armor', n: 1, to: 'self', dur: 'turn' }] },
    art: 'View from inside a dark plastic turret looking out through a narrow bright horizontal slit, a tiny blurred cardboard village and desk lamp visible beyond',
  },
  {
    id: 'rempart-point-de-soudure', pool: 'rempart', rarity: 'common', type: 'maneuver',
    name: { fr: 'Point de soudure', en: 'Tack Weld' },
    flavor: { fr: 'Provisoire depuis 2009.', en: 'Temporary since 2009.' },
    cost: 1, target: 'none', exhaust: true, // rejouée à chaque pioche, la Soudure montait sans fin
    effects: [{ op: 'plating', n: 5, to: 'self' }, { op: 'status', id: 'soudure', n: 2, to: 'self' }],
    up: { effects: [{ op: 'plating', n: 7, to: 'self' }, { op: 'status', id: 'soudure', n: 3, to: 'self' }] },
    art: 'A fine soldering iron tip melting one bright silver bead between two brass brackets on a tank model hull, a thin curl of smoke rising',
  },

  // ─── Peu communes ───────────────────────────────────────────────────────────────────────────────
  {
    id: 'rempart-tole-a-renvoi', pool: 'rempart', rarity: 'uncommon', type: 'system',
    name: { fr: 'Tôle à renvoi', en: 'Kickback Sheet' },
    flavor: { fr: 'Retour à l’expéditeur, port dû.', en: 'Return to sender, postage due.' },
    cost: 1, target: 'none',
    effects: [{ op: 'power', hook: { on: 'deflect', do: [{ op: 'damage', n: 4, to: 'target' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'deflect', do: [{ op: 'damage', n: 6, to: 'target' }] } }] },
    art: 'A curved sheet of polished corrugated tin mounted on the nose of a tank model, throwing three small brass shells back the way they came',
  },
  {
    id: 'rempart-colle-lente', pool: 'rempart', rarity: 'uncommon', type: 'system',
    name: { fr: 'Colle à prise lente', en: 'Slow-Set Glue' },
    flavor: { fr: 'Laisser sécher. Non, encore.', en: 'Let it dry. No, longer.' },
    cost: 1, target: 'none',
    effects: [{ op: 'mod', mods: { platingKept: 8 } }],
    up: { effects: [{ op: 'mod', mods: { platingKept: 12 } }] },
    art: 'A fat glossy bead of honey-colored glue slowly sliding between stacked armor plates on a tank model, rubber bands and clothespins holding everything in place',
  },
  {
    id: 'rempart-pose-etudiee', pool: 'rempart', rarity: 'uncommon', type: 'system',
    name: { fr: 'Pose étudiée', en: 'Studied Pose' },
    cost: 1, target: 'none',
    effects: [{
      op: 'power',
      hook: {
        on: 'turnStart',
        do: [{ op: 'if', c: { k: 'stance', is: 'face' }, then: [{ op: 'plating', n: 4, to: 'self' }], else: [{ op: 'status', id: 'visee', n: 3, to: 'self' }] }],
      },
    }],
    up: {
      effects: [{
        op: 'power',
        hook: {
          on: 'turnStart',
          do: [{ op: 'if', c: { k: 'stance', is: 'face' }, then: [{ op: 'plating', n: 6, to: 'self' }], else: [{ op: 'status', id: 'visee', n: 4, to: 'self' }] }],
        },
      }],
    },
    art: 'A heavy tank model posed proudly on a varnished wooden display plinth under a single spotlight, gun raised, with a tiny jointed wooden mannequin adjusting its angle',
  },
  {
    id: 'rempart-briques-de-pate', pool: 'rempart', rarity: 'uncommon', type: 'system',
    name: { fr: 'Briques de pâte', en: 'Putty Bricks' },
    flavor: { fr: 'Modelées à la main, explosives par accident.', en: 'Hand-sculpted. Explosive by accident.' },
    cost: 1, target: 'none',
    effects: [
      { op: 'status', id: 'reactif', n: 3, to: 'self' },
      { op: 'power', hook: { on: 'pierced', do: [{ op: 'plating', n: 2, to: 'self' }] } },
    ],
    up: {
      effects: [
        { op: 'status', id: 'reactif', n: 5, to: 'self' },
        { op: 'power', hook: { on: 'pierced', do: [{ op: 'plating', n: 3, to: 'self' }] } },
      ],
    },
    art: 'Neat rows of small hand-cut orange clay bricks stuck all over a tank turret, one brick popping off with a puff of dust and sparks',
  },
  {
    id: 'rempart-coup-de-masse', pool: 'rempart', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Coup de masse', en: 'Sledgehammer' },
    cost: 2, target: 'enemy',
    effects: [{ op: 'shot', dmg: { base: 4, per: 2, of: 'armor' }, pen: 7 }],
    up: { effects: [{ op: 'shot', dmg: { base: 8, per: 2, of: 'armor' }, pen: 9 }] },
    art: 'A tiny sledgehammer made from a steel nut and a toothpick crashing down on a plastic tank roof, concentric cracks and grey chips spreading from the impact',
  },
  {
    id: 'rempart-pointe-de-proue', pool: 'rempart', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Pointe de proue', en: 'Prow Spike' },
    flavor: { fr: 'Plus la coque est épaisse, plus la pointe est vexée.', en: 'The thicker the hull, the angrier the spike.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'shot', dmg: 12, pen: { base: 2, per: 0.5, of: 'armor' } }],
    up: { effects: [{ op: 'shot', dmg: 15, pen: { base: 4, per: 0.5, of: 'armor' } }] },
    art: 'A long sharpened brass nail glued like a ship ram to the front of a heavy tank model, piercing straight through a sheet of grey plastic card',
  },
  {
    id: 'rempart-detour-pesant', pool: 'rempart', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Détour pesant', en: 'Ponderous Detour' },
    cost: 2, target: 'enemy',
    effects: [{
      op: 'if', c: { k: 'stance', is: 'mobile' },
      then: [{ op: 'shot', dmg: 18, pen: 7, mods: { flank: true } }],
      else: [{ op: 'shot', dmg: 18, pen: 7 }, { op: 'plating', n: 6, to: 'self' }],
    }],
    up: {
      effects: [{
        op: 'if', c: { k: 'stance', is: 'mobile' },
        then: [{ op: 'shot', dmg: 24, pen: 7, mods: { flank: true } }],
        else: [{ op: 'shot', dmg: 24, pen: 7 }, { op: 'plating', n: 8, to: 'self' }],
      }],
    },
    art: 'Bird-eye view of a heavy tank model driving a wide curve of tracks around a stack of paint pots to reach the unprotected side of another tank',
  },
  {
    id: 'rempart-bordee', pool: 'rempart', rarity: 'uncommon', type: 'shot',
    name: { fr: 'Bordée de façade', en: 'Frontal Broadside' },
    cost: 2, target: 'none',
    effects: [{ op: 'shot', dmg: 11, pen: 6, to: 'foes' }, { op: 'plating', n: { per: 3, of: 'enemies' }, to: 'self' }],
    up: { effects: [{ op: 'shot', dmg: 14, pen: 7, to: 'foes' }, { op: 'plating', n: { per: 4, of: 'enemies' }, to: 'self' }] },
    art: 'A wide tank turret with four plastic gun barrels fanned out like fingers, all firing together, four cotton-wool puffs glowing orange and yellow',
  },
  {
    id: 'rempart-paravent', pool: 'rempart', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Paravent de carton', en: 'Cardboard Screen' },
    flavor: { fr: 'Arrête le vent, les regards et, parfois, les obus.', en: 'Stops drafts, stares and, on occasion, shells.' },
    cost: 1, target: 'none',
    effects: [{ op: 'plating', n: 7, to: 'team' }, { op: 'draw', n: 1 }],
    up: { effects: [{ op: 'plating', n: 10, to: 'team' }, { op: 'draw', n: 1 }] },
    art: 'A folding screen of three thick cardboard panels held by brass hinges standing on a workbench, three small tank models sheltering behind it in warm lamplight',
  },
  {
    id: 'rempart-preter-sa-carcasse', pool: 'rempart', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Prêter sa carcasse', en: 'Lend a Hull' },
    cost: 1, target: 'ally',
    effects: [{ op: 'armor', n: 2, to: 'target', dur: 'turn' }, { op: 'plating', n: 6, to: 'target' }],
    up: { effects: [{ op: 'armor', n: 3, to: 'target', dur: 'turn' }, { op: 'plating', n: 8, to: 'target' }] },
    art: 'An empty hollow plastic tank hull lowered by two fingers like a protective shell over a tiny light tank model, seen in cutaway from the side',
  },
  {
    id: 'rempart-plaque-sur-grappe', pool: 'rempart', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Plaque sur grappe', en: 'Slab on the Sprue' },
    flavor: { fr: 'Ne la détacher qu’en cas de besoin.', en: 'Snap off only when needed.' },
    cost: 2, target: 'none', retain: true,
    effects: [{ op: 'plating', n: 10, to: 'self' }, { op: 'status', id: 'blocage', n: 1, to: 'self' }],
    inHand: [{ on: 'turnEnd', do: [{ op: 'plating', n: 2, to: 'self' }] }],
    up: {
      effects: [{ op: 'plating', n: 14, to: 'self' }, { op: 'status', id: 'blocage', n: 1, to: 'self' }],
      inHand: [{ on: 'turnEnd', do: [{ op: 'plating', n: 3, to: 'self' }] }],
    },
    art: 'One thick unpainted plastic armor slab still attached to its grey sprue frame, leaning against a small wooden parts box, ready to be snapped off',
  },
  {
    id: 'rempart-larguer-du-lest', pool: 'rempart', rarity: 'uncommon', type: 'maneuver',
    name: { fr: 'Larguer du lest', en: 'Drop Ballast' },
    cost: 0, target: 'none', exhaust: true,
    effects: [
      { op: 'armor', n: -1, to: 'self', dur: 'combat' },
      { op: 'energy', n: 2 },
      { op: 'draw', n: 1 },
    ],
    up: {
      effects: [
        { op: 'armor', n: -1, to: 'self', dur: 'combat' },
        { op: 'energy', n: 2 },
        { op: 'draw', n: 2 },
      ],
    },
    art: 'Several heavy plastic armor plates sliding off the sides of a tank model onto the bench with a cloud of dust, the lightened hull bouncing upward',
  },

  // ─── Rares ──────────────────────────────────────────────────────────────────────────────────────
  {
    id: 'rempart-stratifie-maison', pool: 'rempart', rarity: 'rare', type: 'system',
    name: { fr: 'Stratifié maison', en: 'Homemade Laminate' },
    flavor: { fr: 'Dix-sept couches. Personne n’a compté les doigts collés.', en: 'Seventeen layers. Nobody counted the glued fingers.' },
    cost: 3, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnStart', do: [{ op: 'armor', n: 1, to: 'self', dur: 'combat' }] } }],
    up: { cost: 2 },
    art: 'Cutaway slice of a thick armor block made of many alternating layers of plastic card, cardboard and copper foil, glossy resin between the layers, held in a vise',
  },
  {
    id: 'rempart-chrome-miroir', pool: 'rempart', rarity: 'rare', type: 'system',
    name: { fr: 'Chrome miroir', en: 'Mirror Chrome' },
    flavor: { fr: 'Le tireur aura juste le temps de se recoiffer.', en: 'The gunner gets one last look at their hair.' },
    cost: 2, target: 'none',
    effects: [{ op: 'power', hook: { on: 'deflect', perTurn: 3, do: [{ op: 'shot', dmg: 9, pen: 8, to: 'target', mods: { flank: true } }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'deflect', perTurn: 3, do: [{ op: 'shot', dmg: 13, pen: 9, to: 'target', mods: { flank: true } }] } }] },
    art: 'A heavy tank model painted in flawless mirror chrome, reflecting the desk lamp and a distorted incoming brass shell on its curved turret side',
  },
  {
    id: 'rempart-vitrine', pool: 'rempart', rarity: 'rare', type: 'system',
    name: { fr: 'Vitrine fermée à clé', en: 'Locked Display Case' },
    cost: 2, target: 'none',
    effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'plating', n: { per: 0.5, of: 'armor' }, to: 'self' }] } }],
    up: { effects: [{ op: 'power', hook: { on: 'turnEnd', do: [{ op: 'plating', n: { base: 3, per: 0.5, of: 'armor' }, to: 'self' }] } }] },
    art: 'A heavy tank model inside a small glass display cabinet with a brass padlock on its door, warm light inside, dust and scratches on the outer glass',
  },
  {
    id: 'rempart-socle-tournant', pool: 'rempart', rarity: 'rare', type: 'system',
    name: { fr: 'Socle tournant', en: 'Turntable Base' },
    flavor: { fr: 'Le meilleur profil, c’est tous.', en: 'Every side is its good side.' },
    cost: 2, target: 'none',
    // Chaque posture reçoit l'avantage de l'autre.
    effects: [{
      op: 'power',
      hook: {
        on: 'turnStart',
        do: [{ op: 'if', c: { k: 'stance', is: 'face' }, then: [{ op: 'draw', n: 2 }], else: [{ op: 'armor', n: 3, to: 'self', dur: 'turn' }] }],
      },
    }],
    up: { cost: 1 },
    art: 'A tank model on a round motorized turntable display stand, spinning with circular light trails, small gears and a battery visible beneath the disc',
  },
  {
    id: 'rempart-avalanche-de-tole', pool: 'rempart', rarity: 'rare', type: 'shot',
    name: { fr: 'Avalanche de tôle', en: 'Sheet-Metal Landslide' },
    cost: 2, target: 'none',
    effects: [{ op: 'shot', dmg: { base: 8, per: 0.5, of: 'plating' }, pen: 7, to: 'foes' }],
    up: { effects: [{ op: 'shot', dmg: { base: 12, per: 0.5, of: 'plating' }, pen: 8, to: 'foes' }] },
    art: 'A huge pile of metal and plastic armor plates tumbling down a stack of books like a landslide, about to bury two tiny tank models',
  },
  {
    id: 'rempart-arracher-sa-plaque', pool: 'rempart', rarity: 'rare', type: 'shot',
    name: { fr: 'Jeter sa plaque avant', en: 'Hurl the Front Plate' },
    flavor: { fr: 'Techniquement, c’est un projectile.', en: 'Technically, it is a projectile.' },
    cost: 1, target: 'enemy',
    effects: [{ op: 'armor', n: -2, to: 'self', dur: 'combat' }, { op: 'shot', dmg: 24, pen: 9 }],
    up: { effects: [{ op: 'armor', n: -2, to: 'self', dur: 'combat' }, { op: 'shot', dmg: 32, pen: 10 }] },
    art: 'A thick sloped front armor plate flying spinning through the air like a thrown disc, torn glue strands trailing, a tank with an exposed bare nose behind',
  },
  {
    id: 'rempart-muraille-au-metre', pool: 'rempart', rarity: 'rare', type: 'maneuver',
    name: { fr: 'Muraille au mètre', en: 'Wall by the Yard' },
    cost: 'X', target: 'none',
    effects: [
      { op: 'plating', n: { base: 4, per: 7, of: 'x' }, to: 'self' },
      { op: 'armor', n: { per: 1, of: 'x' }, to: 'self', dur: 'turn' },
    ],
    up: {
      effects: [
        { op: 'plating', n: { base: 6, per: 9, of: 'x' }, to: 'self' },
        { op: 'armor', n: { per: 1, of: 'x' }, to: 'self', dur: 'turn' },
      ],
    },
    art: 'A long miniature stone wall of plaster bricks unrolling across the workbench from a yellow measuring tape, with a heavy tank model parked behind it',
  },
  {
    id: 'rempart-cloche-de-verre', pool: 'rempart', rarity: 'rare', type: 'maneuver',
    name: { fr: 'Cloche de verre', en: 'Glass Cloche' },
    flavor: { fr: 'Ne pas toucher. Merci.', en: 'Please do not touch.' },
    cost: 2, target: 'none', exhaust: true,
    effects: [
      { op: 'plating', n: 11, to: 'team' },
      { op: 'status', id: 'fumigene', n: 1, to: 'team' },
      { op: 'status', id: 'vernis', n: 1, to: 'team' },
    ],
    up: {
      effects: [
        { op: 'plating', n: 15, to: 'team' },
        { op: 'status', id: 'fumigene', n: 1, to: 'team' },
        { op: 'status', id: 'vernis', n: 2, to: 'team' },
      ],
    },
    art: 'A large glass bell jar with a round knob covering a small group of tank models on a wooden base, brass shells bouncing harmlessly off the glass',
  },
];

export default cards;
