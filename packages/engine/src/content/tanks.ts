/**
 * Les quatre tanks jouables (SPEC § 3.4).
 *
 * Partage avec le moteur. EN DONNÉES ici, à ne pas recoder dans combat.ts :
 *  - Billard : 3 rebonds (1 de base + `bounces: 2`), 100 % des dégâts gardés (50 de base + `bounceDmgPct: 50`), +2 dégâts par rebond ;
 *  - Casemate : Affût, un hook `turnEnd` qui lit l'énergie restante ;
 *  - Rempart : une carte de moins par tour (`draw: -1`), et la carte en plus de la posture mobile, un hook `turnStart`.
 * CODÉ dans le moteur, car aucun modificateur ne l'exprime : Traversée du Casemate, retour sur le Flanc de la même cible du
 * Billard sans voisin, Renvoi et blindage des postures du Rempart, Récupération du Démonteur (points arrachés par toute l'équipe).
 */
import type { TankDef } from '../types.ts';

const starterDeck = (id: TankDef['id']): string[] => [
  ...Array<string>(4).fill(`${id}-tir`), ...Array<string>(4).fill(`${id}-renfort`), `${id}-special-1`, `${id}-special-2`,
];

const tanks: TankDef[] = [
  {
    id: 'casemate',
    name: { fr: 'Casemate', en: 'Casemate' },
    role: { fr: 'Chasseur de chars', en: 'Tank destroyer' },
    pitch: {
      fr: 'Un seul canon, énorme, et pas de tourelle pour changer d’avis. Il vise longtemps, tire une fois, et compte les trous.',
      en: 'One huge gun and no turret to change its mind. It aims for a long time, fires once, and counts the holes.',
    },
    signature: {
      fr: '**Traversée** : quand un obus perce avec au moins 100 mm de marge, il continue et frappe l’**Avant** de l’ennemi suivant, à droite, à pleins dégâts, avec son propre jet. **Affût** : à la fin de ton tour, chaque Énergie non dépensée te donne 40 mm de **Visée**.',
      en: '**Overpenetration**: when a shell pierces with at least 100 mm to spare, it carries on and hits the **Front** of the next enemy to the right, at full damage, with its own roll. **Ambush**: at the end of your turn, each unspent Energy grants you 40 mm of **Aim**.',
    },
    maxHp: 74, armor: 100, energy: 3,
    mods: {},
    hooks: [{ on: 'turnEnd', if: { k: 'counter', of: 'energy', gte: 1 }, do: [{ op: 'status', id: 'visee', n: { per: 40, of: 'energy' }, to: 'self' }] }],
    deck: starterDeck('casemate'),
    relic: 'casemate-lunette',
    look: { size: 'l', hull: 'sloped', turret: 'casemate', gun: 'huge', paint: '#C8A45C', accent: '#7A5B2E', camo: 'stripes', extras: ['tarp', 'tools', 'antenna'] },
    art: 'A low turretless tank hunter model like a crouching beetle: smooth domed sand-yellow shell, brown stripes, brass periscope, three huge spoked wheels per side, one enormous long gun from a ball mount, small owl decal',
  },
  {
    id: 'billard',
    name: { fr: 'Billard', en: 'Billiard' },
    role: { fr: 'Char léger', en: 'Light tank' },
    pitch: {
      fr: 'Petit calibre, grandes idées. Ses obus ne percent pas toujours du premier coup, et c’est exactement le plan.',
      en: 'Small caliber, big ideas. Its shells do not always pierce the first time, and that is exactly the plan.',
    },
    signature: {
      fr: '**Carambolage** : tes obus gardent 100 % de leurs dégâts en rebondissant, gagnent +4 dégâts et +20 mm à chaque rebond et rebondissent jusqu’à 3 fois. Sans voisin, l’obus revient sur le **Flanc** de la même cible.',
      en: '**Carom**: your shells keep 100% of their damage when they bounce, gain +4 damage and +20 mm on each bounce and bounce up to 3 times. With no neighbor, the shell comes back to the **Flank** of the same target.',
    },
    maxHp: 76, armor: 90, energy: 3,
    mods: { bounces: 2, bounceDmgPct: 50, bounceDmg: 4, bouncePen: 20 },
    hooks: [],
    deck: starterDeck('billard'),
    relic: 'billard-craie',
    look: { size: 's', hull: 'light', turret: 'dome', gun: 'autocannon', paint: '#2F8F6B', accent: '#F2E8CF', camo: 'none', extras: ['antenna', 'lights'] },
    art: 'A small nimble light tank scale model, glossy felt-green hull with one cream racing stripe, round domed turret, short thin gun, plain ivory billiard ball decal on the side',
  },
  {
    id: 'rempart',
    name: { fr: 'Rempart', en: 'Rampart' },
    role: { fr: 'Char lourd', en: 'Heavy tank' },
    pitch: {
      fr: 'Trois épaisseurs de plastique et une rancune tenace. On lui tire dessus ? Il renvoie.',
      en: 'Three layers of plastic and a long memory. Shoot at it and it returns to sender.',
    },
    signature: {
      fr: '**Renvoi** : un obus ennemi qui ricoche sur toi repart vers son tireur, sur le **Flanc**, avec 50 % de ses dégâts et un nouveau jet. **Postures** : une fois par tour, gratuitement, passe en **Posture de face** (+40 mm de **Blindage** à l’**Avant**, **Flanc** à 0) ou en **Posture mobile** (+1 carte piochée au début du tour). Tu commences en **Posture mobile**. Trop lourd pour se presser, tu pioches 4 cartes par tour au lieu de 5.',
      en: '**Return Fire**: an enemy shell that ricochets off you flies back at its shooter, on the **Flank**, with 50% of its damage and a new roll. **Stances**: once per turn, for free, switch to **Head-on Stance** (+40 mm of **Armor** on the **Front**, **Flank** at 0) or **Mobile Stance** (+1 card drawn at the start of the turn). You start in **Mobile Stance**. Too heavy to hurry, you draw 4 cards per turn instead of 5.',
    },
    maxHp: 80, armor: 120, energy: 3,
    mods: { draw: -1 },
    hooks: [{ on: 'turnStart', if: { k: 'stance', is: 'mobile' }, do: [{ op: 'draw', n: 1 }] }],
    deck: starterDeck('rempart'),
    relic: 'rempart-plaque',
    look: { size: 'xl', hull: 'boxy', turret: 'wide', gun: 'short', paint: '#6F8496', accent: '#3B4A57', camo: 'splinter', extras: ['skirts', 'spikes', 'tools'] },
    art: 'A massive slab-sided heavy tank scale model, blue-grey splinter camouflage, very thick front plate with bolt heads, wide flat turret, short fat gun, side skirts and bent metal hooks',
  },
  {
    id: 'demonteur',
    name: { fr: 'Démonteur', en: 'Wrecker' },
    role: { fr: 'Char du génie', en: 'Engineer tank' },
    pitch: {
      fr: 'Une grue, une pince et aucune notice. Tout ce qui dépasse chez les autres finit dans sa boîte à rabiots.',
      en: 'A crane, a claw and no instructions. Anything sticking out of anyone else ends up in its spares box.',
    },
    signature: {
      fr: '**Récupération** : chaque tranche de 20 mm de **Blindage** arrachée à un ennemi, par toi ou un **allié**, te donne 1 **Pièce**, ricochets compris. Tu gardes tes **Pièces** pendant tout le combat et tu les dépenses avec tes cartes.',
      en: '**Salvage**: every 20 mm of **Armor** stripped from an enemy, by you or an **ally**, gives you 1 **Part**, ricochets included. You keep your **Parts** for the whole combat and spend them with your cards.',
    },
    maxHp: 78, armor: 100, energy: 3,
    mods: {},
    hooks: [],
    deck: starterDeck('demonteur'),
    relic: 'demonteur-pince',
    look: { size: 'm', hull: 'halftrack', turret: 'crane', gun: 'claw', paint: '#D2702F', accent: '#3E3A36', camo: 'primer', extras: ['tools', 'plow', 'jerrycans', 'sprue'] },
    art: 'A stocky engineering tank scale model, orange paint over grey primer patches, folding brass crane arm with a claw, short stubby gun, dozer blade, baskets full of salvaged plastic parts',
  },
];

export default tanks;
