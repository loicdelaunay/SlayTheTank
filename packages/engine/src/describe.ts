/**
 * Textes de règles FR/EN, déduits des données : une carte ne porte jamais de description écrite à la main.
 *
 * Balises produites : `**mot-clé**` (infobulle, voir `keywordOf`) et `{dmg:9}`, `{pen:7}`, `{plating:5}`, `{armor:4}`, `{energy:1}`,
 * `{part:2}`. Une balise ne porte QUE le nombre : les mots sont dans la phrase, qui reste juste sans mise en forme (`plainText`).
 *
 * Fonctionnement : chaque effet devient une phrase. Les conditions et déclencheurs sont des « têtes » empilées devant deux-points :
 * « À chaque ricochet, si ta main est vide : pioche 1 carte et gagne 2 Renfort. »
 */
import type {
  Ammo, CardBody, CardInst, CardPool, CardTarget, CardType, Cond, Counter, Effect, EnemyDef, EventDef, Hook, IntentKind, L10n, Lang,
  Mods, MoveDef, PotionDef, RelicDef, RunCond, RunEffect, ShotMods, Stance, StatusId, To, Trigger, TurretKind, Val,
} from './types.ts';
import { AMMO, MINE, OVERDRIVE, SHOT, TURRET } from './balance.ts';
import { cardBody, CARDS, ENEMIES, POTIONS, potionDef, relicDef, RELICS, TANKS } from './registry.ts';
import { describeStatus, STATUSES } from './statuses.ts';

export { describeStatus };

/** Valeurs courantes (`cardNumbers`, `IntentPreview.numbers`…). Un tableau suit l'ordre de lecture des effets ; un nombre vaut pour le premier. */
export interface DescribeCtx {
  dmg?: number | readonly number[];
  pen?: number | readonly number[];
  plating?: number | readonly number[];
  /** PEN du premier obus de chaque tir, quand la Visée ne sert qu'à lui : le texte le dit entre parenthèses. */
  first?: readonly (number | null)[];
}

// ─── Contexte de rédaction ────────────────────────────────────────────────────────────────────────
/** Ce que désigne « target » là où l'effet s'exécute. */
type TargetIs = 'enemy' | 'ally' | 'hit' | 'killed' | 'shooter' | 'card';
/** Ce que compte 'x'. */
type XIs = 'energy' | 'torn' | 'hp' | 'parts' | 'mines';
type LiveTag = 'dmg' | 'pen' | 'plating';

interface Ctx {
  lang: Lang;
  /** you = le joueur lit sa carte (impératif) ; foe = on décrit un ennemi (troisième personne). */
  pov: 'you' | 'foe';
  target: TargetIs;
  /** Cible sous-entendue (« Applique 2 Fissuré ») ou à nommer (« … à l'ennemi touché »). */
  implicit: boolean;
  x: XIs;
  /** Dans une carte Système, un pouvoir permanent se passe de « jusqu'à la fin du combat ». */
  permanent: boolean;
  /** Ce que le moteur reporte au tour suivant, parce que l'effet tombe trop tard pour en profiter. */
  late: 'none' | 'energy' | 'energyAndDraw';
  /** Le texte est celui d'un Tir : le compteur de Tirs du tour comprend la carte elle-même. */
  isShot: boolean;
  live?: DescribeCtx;
  seen: Record<LiveTag, number>;
  /** L'allié a déjà été nommé dans ce texte. */
  allyNamed: { v: boolean };
  /** Le dernier tir de la carte compte plusieurs obus. */
  salvo: { v: boolean };
  /** La dernière phrase parlait d'un seul autre que toi (« un allié gagne… ») : « gagne » se lirait encore à la troisième personne. */
  other: { v: boolean };
}

function newCtx(lang: Lang, over: Partial<Ctx> = {}): Ctx {
  return {
    lang, pov: 'you', target: 'enemy', implicit: true, x: 'energy', permanent: false, late: 'none', isShot: false,
    seen: { dmg: 0, pen: 0, plating: 0 }, allyNamed: { v: false }, salvo: { v: false }, other: { v: false }, ...over,
  };
}
const pick = (c: Ctx, fr: string, en: string): string => (c.lang === 'fr' ? fr : en);

// ─── Typographie ──────────────────────────────────────────────────────────────────────────────────
const NBSP = '\u00A0';
/** Espaces insécables du français devant : ; ! ? % » et après «. */
function typo(text: string, lang: Lang): string {
  const curly = text.replace(/(?<=\p{L})'/gu, '’');
  if (lang === 'en') return curly;
  return curly.replace(/[ \u00A0]+([:;!?%»])/g, `${NBSP}$1`).replace(/«[ \u00A0]*/g, `«${NBSP}`);
}
const capital = (s: string): string => s.replace(/^(\**)(\p{Ll})/u, (_, stars: string, ch: string) => stars + ch.toUpperCase());
function listOf(items: readonly string[], lang: Lang, word?: string): string {
  if (items.length < 2) return items[0] ?? '';
  const last = items[items.length - 1] ?? '';
  const link = word ?? (lang === 'fr' ? 'et' : 'and');
  return `${items.slice(0, -1).join(', ')} ${link} ${last}`;
}
/** « de Visée », « d'Incendie ». Les balises de gras ne comptent pas. */
const de = (label: string): string => (/^\**[aeiouyéèêàâîôûœ]/i.test(label) ? `d’${label}` : `de ${label}`);
const num = (n: number, lang: Lang): string => {
  const s = String(Math.abs(Math.round(n * 100) / 100));
  return (n < 0 ? '−' : '') + (lang === 'fr' ? s.replace('.', ',') : s);
};
const signed = (n: number, lang: Lang): string => (n < 0 ? '' : '+') + num(n, lang);
/** Accord : le français met au pluriel à partir de 2, l'anglais dès que ce n'est pas 1. */
const many = (n: number, lang: Lang): boolean => (lang === 'fr' ? Math.abs(n) >= 2 : Math.abs(n) !== 1);

/** Retire les balises : lecture d'écran, journal, tests. */
export const plainText = (text: string): string =>
  text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\{\w+:([^}]+)\}/g, '$1');

// ─── Vocabulaire ──────────────────────────────────────────────────────────────────────────────────
type Forms = readonly [one: string, many: string];
interface Noun { fr: Forms; en: Forms; fem?: boolean }
const noun = (fr1: string, frN: string, en1: string, enN: string, fem = false): Noun => ({ fr: [fr1, frN], en: [en1, enN], fem });
const same = (fr: string, en: string): Noun => noun(fr, fr, en, en);

const DAMAGE = noun('dégât', 'dégâts', 'damage', 'damage');
const PLATING = same('**Renfort**', '**Plating**');
const ARMOR = same('mm de **Blindage**', 'mm of **Armor**');
const ENERGY = same('Énergie', 'Energy');
const PARTS = noun('**Pièce**', '**Pièces**', '**Part**', '**Parts**', true);
const CARD = noun('carte', 'cartes', 'card', 'cards', true);
const HP = same('PV', 'HP');
const SHELL = noun('obus', 'obus', 'shell', 'shells');
const TURRETS = noun('**Tourelle**', '**Tourelles**', '**Turret**', '**Turrets**', true);
/** Types d'obus : nom, règle propre. */
export const AMMO_TEXTS: Record<Ammo, Keyword> = {
  ap: { name: { fr: 'Perforant', en: 'Armor-Piercing' }, text: {
    fr: `Obus classique. Il profite de la surperforation\u00a0: +${SHOT.overPct}\u00a0% de dégâts par tranche de ${SHOT.overStep} mm de PEN au-dessus du Blindage.`,
    en: `The standard shell. It benefits from overmatch: +${SHOT.overPct}% damage for every ${SHOT.overStep} mm of PEN above the Armor.` } },
  apcr: { name: { fr: 'Sous-calibré', en: 'Sabot' }, text: { fr: 'Très haute pénétration, dégâts modestes. Pas de surperforation.', en: 'Very high penetration, modest damage. No overmatch.' } },
  heat: { name: { fr: 'Charge creuse', en: 'Shaped Charge' }, text: {
    fr: `Ignore le Renfort et ne rebondit jamais. En perçant, elle laisse ${AMMO.heat.breaches} Brèches au lieu d’une.`,
    en: `Ignores Plating and never bounces. When it pierces, it leaves ${AMMO.heat.breaches} Breaches instead of one.` } },
  he: { name: { fr: 'Explosif', en: 'High-Explosive' }, text: {
    fr: `Perce mal, mais fait la moitié de ses dégâts même sans percer, et arrache ${AMMO.he.tear} mm de Blindage à chaque impact. Ne rebondit pas.`,
    en: `Pierces poorly, but deals half its damage even without piercing, and strips ${AMMO.he.tear} mm of Armor on each impact. Does not bounce.` } },
  fire: { name: { fr: 'Incendiaire', en: 'Incendiary' }, text: {
    fr: `Applique ${AMMO.fire.burn} Incendie à chaque impact. S’il perce, +1 Incendie par Brèche déjà ouverte.`,
    en: `Applies ${AMMO.fire.burn} Fire on each impact. If it pierces, +1 Fire per Breach already open.` } },
  mg: { name: { fr: 'Petit calibre', en: 'Small Caliber' }, text: {
    fr: `Rafale de petits obus. Ils profitent des Brèches sans en laisser, et n’usent que ${SHOT.wearSmall} mm en ricochant.`,
    en: `A burst of small shells. They benefit from Breaches without leaving any, and only wear ${SHOT.wearSmall} mm when they ricochet.` } },
};
/** Tourelles : nom, et ce qu'elles font. */
export const TURRET_TEXTS: Record<TurretKind, { name: L10n; does: (level: number) => L10n; grows: L10n }> = {
  gatling: { name: { fr: 'Tourelle Gatling', en: 'Gatling Turret' }, grows: { fr: `+${TURRET.gatling.grow} obus après chaque tir`, en: `+${TURRET.gatling.grow} shell after each burst` },
    does: (n) => ({ fr: `tire ${n} petits obus de ${TURRET.gatling.dmg} dégâts, PEN ${TURRET.gatling.pen} mm, sur des ennemis au hasard`, en: `fires ${n} small shells for ${TURRET.gatling.dmg} damage each, PEN ${TURRET.gatling.pen} mm, at random enemies` }) },
  mortier: { name: { fr: 'Tourelle mortier', en: 'Mortar Turret' }, grows: { fr: `+${TURRET.mortier.grow} dégâts après chaque tir`, en: `+${TURRET.mortier.grow} damage after each shot` },
    does: (n) => ({ fr: `tire un obus explosif de ${n} dégâts, PEN ${TURRET.mortier.pen} mm, sur un ennemi au hasard`, en: `fires a high-explosive shell for ${n} damage, PEN ${TURRET.mortier.pen} mm, at a random enemy` }) },
  chalumeau: { name: { fr: 'Tourelle chalumeau', en: 'Torch Turret' }, grows: { fr: `+${TURRET.chalumeau.grow} Incendie après chaque tir`, en: `+${TURRET.chalumeau.grow} Fire after each shot` },
    does: (n) => ({ fr: `applique ${n} Incendie à un ennemi au hasard`, en: `applies ${n} Fire to a random enemy` }) },
  treuil: { name: { fr: 'Tourelle atelier', en: 'Workshop Turret' }, grows: { fr: `+${TURRET.treuil.grow} Renfort après chaque tour`, en: `+${TURRET.treuil.grow} Plating after each turn` },
    does: (n) => ({ fr: `te donne ${n} Renfort`, en: `grants you ${n} Plating` }) },
};

const TYPE_NOUN: Record<CardType, Noun> = {
  shot: noun('Tir', 'Tirs', 'Shot', 'Shots'),
  maneuver: noun('Manœuvre', 'Manœuvres', 'Maneuver', 'Maneuvers', true),
  system: noun('Système', 'Systèmes', 'System', 'Systems'),
  malus: noun('Panne', 'Pannes', 'Fault', 'Faults', true),
};
/** Libellés des types de carte, pour l'interface. */
export const CARD_TYPE_NAMES: Record<CardType, L10n> = {
  shot: { fr: 'Tir', en: 'Shot' }, maneuver: { fr: 'Manœuvre', en: 'Maneuver' },
  system: { fr: 'Système', en: 'System' }, malus: { fr: 'Panne', en: 'Fault' },
};
/** Ce que chaque type de carte a de particulier. */
export const CARD_TYPE_TEXTS: Record<CardType, L10n> = {
  shot: { fr: 'Une attaque\u00a0: elle tire un ou plusieurs obus.', en: 'An attack: it fires one or more shells.' },
  maneuver: { fr: 'Se protéger, piocher, préparer un coup\u00a0: tout ce qui ne tire pas d’obus.', en: 'Protect yourself, draw, set up a move: anything that fires no shell.' },
  system: { fr: 'Une fois jouée, la carte agit jusqu’à la fin du combat.', en: 'Once played, the card stays active until the end of combat.' },
  malus: { fr: 'Une carte gênante\u00a0: elle encombre ta main, souvent avec un effet néfaste.', en: 'A nuisance: it clogs your hand, often with a harmful effect.' },
};
const STANCE_NAME: Record<Stance, L10n> = {
  face: { fr: '**Posture de face**', en: '**Head-on Stance**' },
  mobile: { fr: '**Posture mobile**', en: '**Mobile Stance**' },
};

/** Verbes : impératif, 3e personne du singulier, 3e du pluriel ; en anglais, base et 3e du singulier. */
interface Verb { fr: readonly [imp: string, sg: string, pl: string]; en: readonly [base: string, sg: string] }
const er = (stem: string, en: string, enS = `${en}s`): Verb => ({ fr: [`${stem}e`, `${stem}e`, `${stem}ent`], en: [en, enS] });
const V = {
  gain: er('gagn', 'gain'), draw: er('pioch', 'draw'), deal: er('inflig', 'deal'), apply: er('appliqu', 'apply', 'applies'),
  tear: { fr: ['**arrache**', '**arrache**', '**arrachent**'], en: ['**strip**', '**strips**'] } as Verb,
  fire: er('tir', 'fire'), remove: er('retir', 'remove'), add: er('ajout', 'add'),
  recover: { fr: ['récupère', 'récupère', 'récupèrent'], en: ['recover', 'recovers'] } as Verb,
  lose: { fr: ['perds', 'perd', 'perdent'], en: ['lose', 'loses'] } as Verb,
  suffer: { fr: ['subis', 'subit', 'subissent'], en: ['suffer', 'suffers'] } as Verb,
  take: { fr: ['subis', 'subit', 'subissent'], en: ['take', 'takes'] } as Verb,
  summon: { fr: ['appelle', 'appelle', 'appellent'], en: ['call in', 'calls in'] } as Verb,
  escape: { fr: ['quitte', 'quitte', 'quittent'], en: ['leave', 'leaves'] } as Verb,
} satisfies Record<string, Verb>;

/** Destinataire nommé. `subj` : sujet ; `to` : « à … » ; `of` : « de … » ; `poss` : possessif anglais. */
interface Who { subj: string; to: string; of: string; poss: string; plural: boolean }
const who = (c: Ctx, fr: readonly [string, string, string], en: readonly [string, string?], plural = false): Who => ({
  subj: pick(c, fr[0], en[0]), to: pick(c, fr[1], `to ${en[0]}`), of: pick(c, fr[2], `of ${en[0]}`),
  poss: en[1] ?? `${en[0]}’s`, plural,
});

function targetWho(c: Ctx): Who {
  const foe = c.pov === 'foe';
  switch (c.target) {
    case 'enemy': return who(c, ['la cible', 'à la cible', 'de la cible'], ['the target']);
    case 'ally': {
      const again = c.allyNamed.v;
      c.allyNamed.v = true;
      return again
        ? who(c, ['cet **allié**', 'à cet **allié**', 'de cet **allié**'], ['that **ally**'])
        : who(c, ['un **allié**', 'à un **allié**', 'd’un **allié**'], ['an **ally**']);
    }
    case 'hit': return foe
      ? who(c, ['le joueur touché', 'au joueur touché', 'du joueur touché'], ['the player hit'])
      : who(c, ['l’ennemi touché', 'à l’ennemi touché', 'de l’ennemi touché'], ['the enemy hit']);
    case 'killed': return who(c, ['l’unité détruite', 'à l’unité détruite', 'de l’unité détruite'], ['the destroyed unit']);
    case 'shooter': return who(c, ['le tireur', 'au tireur', 'du tireur'], ['the shooter']);
    case 'card': return who(c, ['la cible de la carte', 'à la cible de la carte', 'de la cible de la carte'], ['the card’s target', 'the card’s target’s']);
  }
}
function whoIs(c: Ctx, to: Exclude<To, 'self'>): Who {
  const foe = c.pov === 'foe';
  switch (to) {
    case 'target': return targetWho(c);
    case 'foes': return foe
      ? who(c, ['tous les joueurs', 'à tous les joueurs', 'de tous les joueurs'], ['all players', 'all players’'], true)
      : who(c, ['tous les ennemis', 'à tous les ennemis', 'de tous les ennemis'], ['all enemies', 'all enemies’'], true);
    case 'randomFoe': return foe
      ? who(c, ['un joueur au hasard', 'à un joueur au hasard', 'd’un joueur au hasard'], ['a random player'])
      : who(c, ['un ennemi au hasard', 'à un ennemi au hasard', 'd’un ennemi au hasard'], ['a random enemy']);
    case 'allies': return foe
      ? who(c, ['les autres ennemis', 'aux autres ennemis', 'des autres ennemis'], ['the other enemies', 'the other enemies’'], true)
      : who(c, ['tes alliés', 'à tes alliés', 'de tes alliés'], ['your allies', 'your allies’'], true);
    case 'team': return foe
      ? who(c, ['tous les ennemis', 'à tous les ennemis', 'de tous les ennemis'], ['all enemies', 'all enemies’'], true)
      : who(c, ['toute l’équipe', 'à toute l’équipe', 'de toute l’équipe'], ['the whole team']);
  }
}
/** Complément « à … » d'un effet que je pose sur quelqu'un ; vide si la cible va de soi. */
function onto(c: Ctx, to: Exclude<To, 'self'>): string {
  return to === 'target' && c.implicit ? '' : ` ${whoIs(c, to).to}`;
}
/** Un sujet nommé est encadré de deux caractères de contrôle, pour ne pas le répéter dans la proposition suivante. */
const SUBJECT = /^\u0001([^\u0002]*)\u0002 /;
const unmark = (s: string): string => s.replace(/[\u0001\u0002]/g, '');
/** « un allié » et « cet allié » désignent la même unité. */
const sameSubject = (a: string, b: string): boolean => {
  const bare = (x: string): string | null => SUBJECT.exec(x)?.[1]?.replace(/^(un|cet|an|that) /, '') ?? null;
  return bare(a) !== null && bare(a) === bare(b);
};
/** Verbe conjugué, précédé de son sujet si ce n'est pas soi. */
function act(c: Ctx, verb: Verb, to: To = 'self'): string {
  if (to === 'self') {
    const unclear = c.other.v;
    c.other.v = false;
    if (c.pov === 'foe') return pick(c, verb.fr[1], verb.en[1]);
    // « Un allié gagne 9 Renfort. Toi, tu gagnes 3 Renfort. »
    return pick(c, unclear ? `toi, tu ${verb.fr[0].replace(/e(\**)$/, 'es$1')}` : verb.fr[0], verb.en[0]);
  }
  const w = whoIs(c, to);
  c.other.v = !w.plural;
  return `\u0001${w.subj}\u0002 ${w.plural ? pick(c, verb.fr[2], verb.en[0]) : pick(c, verb.fr[1], verb.en[1])}`;
}
const my = (c: Ctx, fr: readonly [you: string, it: string], en: readonly [you: string, it: string]): string =>
  pick(c, fr[c.pov === 'you' ? 0 : 1], en[c.pov === 'you' ? 0 : 1]);

// ─── Nombres et valeurs ───────────────────────────────────────────────────────────────────────────
type Tag = LiveTag | 'armor' | 'energy' | 'part' | null;
const tagged = (c: Ctx, tag: Tag, n: number): string => (tag ? `{${tag}:${num(n, c.lang)}}` : num(n, c.lang));
/** « 9 dégâts », nombre et nom accordés. */
const count = (c: Ctx, tag: Tag, n: number, unit: Noun): string => `${tagged(c, tag, n)} ${unit[c.lang][many(n, c.lang) ? 1 : 0]}`;

/** Prochaine valeur courante fournie par l'interface pour cette balise. */
function liveValue(c: Ctx, tag: Tag): number | undefined {
  if (tag !== 'dmg' && tag !== 'pen' && tag !== 'plating') return undefined;
  const at = c.seen[tag]++;
  const given = c.live?.[tag];
  return typeof given === 'number' ? (at === 0 ? given : undefined) : given?.[at];
}

interface CounterText {
  /** Après « par » / « per ». */
  per: Noun;
  /** « tu as {q} … » : phrase autour d'une quantité rédigée. */
  has: (c: Ctx, q: Quantity) => string;
  /** Tournure pour « aucun » ; à défaut « exactement 0 ». */
  none?: (c: Ctx) => string;
  /** Tournure pour « au moins 1 ». */
  some?: (c: Ctx) => string;
  /** « égal à … », quand la valeur vaut exactement le compteur. */
  equal?: (c: Ctx) => string;
}
interface Quantity { text: string; n: number }
const nounFor = (c: Ctx, q: Quantity, n: Noun): string => `${q.text} ${n[c.lang][many(q.n, c.lang) ? 1 : 0]}`;
const have = (c: Ctx): string => my(c, ['tu as', 'il a'], ['you have', 'it has']);
const did = (c: Ctx, fr: string, en: string): string => my(c, [`tu as ${fr}`, `il a ${fr}`], [`you have ${en}`, `it has ${en}`]);
const times = noun('fois', 'fois', 'time', 'times', true);

const COUNTERS: Record<Exclude<Counter, `self:${StatusId}` | `target:${StatusId}` | 'x'>, CounterText> = {
  hand: {
    per: noun('carte en main', 'cartes en main', 'card in hand', 'cards in hand', true),
    has: (c, q) => `${have(c)} ${nounFor(c, q, CARD)} ${pick(c, 'en main', 'in hand')}`,
    none: (c) => my(c, ['ta main est vide', 'sa main est vide'], ['your hand is empty', 'its hand is empty']),
  },
  draw: {
    per: noun('carte dans ta pioche', 'cartes dans ta pioche', 'card in your draw pile', 'cards in your draw pile', true),
    has: (c, q) => pick(c, `ta pioche contient ${nounFor(c, q, CARD)}`, `your draw pile holds ${nounFor(c, q, CARD)}`),
    none: (c) => pick(c, 'ta pioche est vide', 'your draw pile is empty'),
  },
  discard: {
    per: noun('carte dans ta défausse', 'cartes dans ta défausse', 'card in your discard pile', 'cards in your discard pile', true),
    has: (c, q) => pick(c, `ta défausse contient ${nounFor(c, q, CARD)}`, `your discard pile holds ${nounFor(c, q, CARD)}`),
    none: (c) => pick(c, 'ta défausse est vide', 'your discard pile is empty'),
  },
  exhaust: {
    per: noun('carte **épuisée**', 'cartes **épuisées**', '**exhausted** card', '**exhausted** cards', true),
    has: (c, q) => `${have(c)} ${nounFor(c, q, noun('carte **épuisée**', 'cartes **épuisées**', '**exhausted** card', '**exhausted** cards'))}`,
    none: (c) => my(c, ['tu n’as aucune carte **épuisée**', 'il n’a aucune carte **épuisée**'], ['you have no **exhausted** cards', 'it has no **exhausted** cards']),
  },
  cardsThisTurn: {
    per: noun('carte jouée ce tour', 'cartes jouées ce tour', 'card played this turn', 'cards played this turn', true),
    has: (c, q) => `${did(c, 'joué', 'played')} ${nounFor(c, q, CARD)} ${pick(c, 'ce tour', 'this turn')}`,
    none: (c) => pick(c, 'aucune carte n’a été jouée ce tour', 'no card was played this turn'),
  },
  shotsThisTurn: {
    per: noun('Tir joué ce tour', 'Tirs joués ce tour', 'Shot played this turn', 'Shots played this turn'),
    has: (c, q) => `${did(c, 'joué', 'played')} ${nounFor(c, q, TYPE_NOUN.shot)} ${pick(c, 'ce tour', 'this turn')}`,
    none: (c) => pick(c, 'aucun Tir n’a été joué ce tour', 'no Shot was played this turn'),
  },
  piercesThisTurn: impacts('perforation', 'perforations', 'percé', 'pierce', 'pierces', 'pierced', true, 'ce tour', 'this turn'),
  ricochetsThisTurn: impacts('ricochet', 'ricochets', 'ricoché', 'ricochet', 'ricochets', 'ricocheted', false, 'ce tour', 'this turn'),
  piercesThisCombat: impacts('perforation', 'perforations', 'percé', 'pierce', 'pierces', 'pierced', true, 'ce combat', 'this combat'),
  ricochetsThisCombat: impacts('ricochet', 'ricochets', 'ricoché', 'ricochet', 'ricochets', 'ricocheted', false, 'ce combat', 'this combat'),
  tornThisTurn: torn('ce tour', 'this turn'),
  tornThisCombat: torn('ce combat', 'this combat'),
  armor: {
    per: same('mm de **Blindage**', 'mm of **Armor**'),
    has: (c, q) => `${have(c)} ${nounFor(c, q, ARMOR)}`,
    none: (c) => my(c, ['tu n’as plus de **Blindage**', 'il n’a plus de **Blindage**'], ['you have no **Armor**', 'it has no **Armor**']),
    equal: (c) => my(c, ['ton **Blindage**', 'son **Blindage**'], ['your **Armor**', 'its **Armor**']),
  },
  plating: {
    per: noun('point de **Renfort**', 'points de **Renfort**', 'point of **Plating**', 'points of **Plating**'),
    has: (c, q) => `${have(c)} ${nounFor(c, q, PLATING)}`,
    none: (c) => my(c, ['tu n’as pas de **Renfort**', 'il n’a pas de **Renfort**'], ['you have no **Plating**', 'it has no **Plating**']),
    some: (c) => my(c, ['tu as du **Renfort**', 'il a du **Renfort**'], ['you have **Plating**', 'it has **Plating**']),
    equal: (c) => my(c, ['ton **Renfort**', 'son **Renfort**'], ['your **Plating**', 'its **Plating**']),
  },
  parts: {
    per: PARTS,
    has: (c, q) => `${have(c)} ${nounFor(c, q, PARTS)}`,
    none: (c) => pick(c, 'tu n’as aucune **Pièce**', 'you have no **Parts**'),
  },
  turrets: {
    per: TURRETS,
    has: (c, q) => `${have(c)} ${nounFor(c, q, TURRETS)}`,
    none: (c) => pick(c, 'tu n’as aucune **Tourelle**', 'you have no **Turrets**'),
    some: (c) => pick(c, 'tu as une **Tourelle**', 'you have a **Turret**'),
  },
  minesThisCombat: {
    per: noun('**Mine** explosée ce combat', '**Mines** explosées ce combat', '**Mine** set off this combat', '**Mines** set off this combat', true),
    has: (c, q) => pick(c, `${nounFor(c, q, noun('**Mine**', '**Mines**', '**Mine**', '**Mines**', true))} ont explosé ce combat`, `${nounFor(c, q, noun('', '', '**Mine**', '**Mines**'))} went off this combat`),
  },
  energy: {
    per: same('Énergie restante', 'Energy left'),
    has: (c, q) => pick(c, `il te reste ${nounFor(c, q, ENERGY)}`, `you have ${nounFor(c, q, ENERGY)} left`),
    none: (c) => pick(c, 'il ne te reste plus d’Énergie', 'you have no Energy left'),
  },
  hp: { per: same('PV', 'HP'), has: (c, q) => `${have(c)} ${nounFor(c, q, HP)}` },
  missingHp: {
    per: noun('PV manquant', 'PV manquants', 'missing HP', 'missing HP'),
    has: (c, q) => my(c, [`il te manque ${nounFor(c, q, HP)}`, `il lui manque ${nounFor(c, q, HP)}`], [`you are missing ${nounFor(c, q, HP)}`, `it is missing ${nounFor(c, q, HP)}`]),
    none: (c) => my(c, ['tu as tous tes PV', 'il a tous ses PV'], ['you are at full HP', 'it is at full HP']),
    some: (c) => my(c, ['il te manque des PV', 'il lui manque des PV'], ['you are missing HP', 'it is missing HP']),
  },
  turn: {
    per: noun('tour de combat', 'tours de combat', 'combat turn', 'combat turns'),
    has: (c, q) => pick(c, `le combat en est à ${q.text} ${many(q.n, 'fr') ? 'tours' : 'tour'}`, `the combat is ${q.text} ${many(q.n, 'en') ? 'turns' : 'turn'} in`),
  },
  enemies: {
    per: noun('ennemi', 'ennemis', 'enemy', 'enemies'),
    has: (c, q) => pick(c, `il y a ${nounFor(c, q, ENEMY)}`, `there ${many(q.n, 'en') ? 'are' : 'is'} ${nounFor(c, q, ENEMY)}`),
  },
  allies: {
    per: noun('**allié**', '**alliés**', '**ally**', '**allies**'),
    has: (c, q) => `${have(c)} ${nounFor(c, q, noun('**allié**', '**alliés**', '**ally**', '**allies**'))}`,
    none: (c) => my(c, ['tu n’as plus d’**allié**', 'il est seul'], ['you have no **ally** left', 'it is alone']),
    some: (c) => my(c, ['tu as un **allié**', 'il n’est pas seul'], ['you have an **ally**', 'it is not alone']),
  },
  relics: {
    per: noun('artefact', 'artefacts', 'relic', 'relics'),
    has: (c, q) => `${have(c)} ${nounFor(c, q, noun('artefact', 'artefacts', 'relic', 'relics'))}`,
  },
  targetArmor: {
    per: same('mm de **Blindage** de la cible', 'mm of the target’s **Armor**'),
    has: (c, q) => `${targetWho(c).subj} ${pick(c, 'a', 'has')} ${nounFor(c, q, ARMOR)}`,
    none: (c) => `${targetWho(c).subj} ${pick(c, 'n’a plus de **Blindage**', 'has no **Armor** left')}`,
    some: (c) => `${targetWho(c).subj} ${pick(c, 'a encore du **Blindage**', 'still has **Armor**')}`,
    equal: (c) => { const w = targetWho(c); return pick(c, `le **Blindage** ${w.of}`, `${w.poss} **Armor**`); },
  },
  targetPlating: {
    per: noun('point de **Renfort** de la cible', 'points de **Renfort** de la cible', 'point of the target’s **Plating**', 'points of the target’s **Plating**'),
    has: (c, q) => `${targetWho(c).subj} ${pick(c, 'a', 'has')} ${nounFor(c, q, PLATING)}`,
    none: (c) => `${targetWho(c).subj} ${pick(c, 'n’a pas de **Renfort**', 'has no **Plating**')}`,
    some: (c) => `${targetWho(c).subj} ${pick(c, 'a du **Renfort**', 'has **Plating**')}`,
    equal: (c) => { const w = targetWho(c); return pick(c, `le **Renfort** ${w.of}`, `${w.poss} **Plating**`); },
  },
  targetMissingHp: {
    per: noun('PV manquant de la cible', 'PV manquants de la cible', 'HP missing from the target', 'HP missing from the target'),
    has: (c, q) => { const w = targetWho(c); return pick(c, `il manque ${nounFor(c, q, HP)} ${w.to}`, `${w.subj} is missing ${nounFor(c, q, HP)}`); },
    none: (c) => `${targetWho(c).subj} ${pick(c, 'a tous ses PV', 'is at full HP')}`,
    some: (c) => `${targetWho(c).subj} ${pick(c, 'a déjà perdu des PV', 'has already lost HP')}`,
  },
};
const ENEMY = noun('ennemi', 'ennemis', 'enemy', 'enemies');

function impacts(fr1: string, frN: string, frDid: string, en1: string, enN: string, enDid: string, fem: boolean, frWhen: string, enWhen: string): CounterText {
  return {
    per: noun(`**${fr1}** ${frWhen}`, `**${frN}** ${frWhen}`, `**${en1}** ${enWhen}`, `**${enN}** ${enWhen}`, fem),
    has: (c, q) => my(c,
      [`tes obus ont ${frDid} ${nounFor(c, q, times)} ${frWhen}`, `ses obus ont ${frDid} ${nounFor(c, q, times)} ${frWhen}`],
      [`your shells have ${enDid} ${nounFor(c, q, times)} ${enWhen}`, `its shells have ${enDid} ${nounFor(c, q, times)} ${enWhen}`]),
    none: (c) => my(c,
      [`aucun de tes obus n’a ${frDid} ${frWhen}`, `aucun de ses obus n’a ${frDid} ${frWhen}`],
      [`none of your shells have ${enDid} ${enWhen}`, `none of its shells have ${enDid} ${enWhen}`]),
    some: (c) => my(c,
      [`un de tes obus a ${frDid} ${frWhen}`, `un de ses obus a ${frDid} ${frWhen}`],
      [`one of your shells has ${enDid} ${enWhen}`, `one of its shells has ${enDid} ${enWhen}`]),
  };
}
function torn(frWhen: string, enWhen: string): CounterText {
  return {
    per: same(`mm de **Blindage** **arraché** ${frWhen}`, `mm of **Armor** **stripped** ${enWhen}`),
    has: (c, q) => `${did(c, '**arraché**', '**stripped**')} ${nounFor(c, q, ARMOR)} ${pick(c, frWhen, enWhen)}`,
    none: (c) => pick(c, `tu n’as pas **arraché** de **Blindage** ${frWhen}`, `you have not **stripped** any **Armor** ${enWhen}`),
    some: (c) => pick(c, `tu as **arraché** du **Blindage** ${frWhen}`, `you have **stripped** **Armor** ${enWhen}`),
  };
}
const X_TEXT: Record<XIs, CounterText> = {
  energy: { per: same('Énergie dépensée', 'Energy spent'), has: (c, q) => pick(c, `tu dépenses ${nounFor(c, q, ENERGY)}`, `you spend ${nounFor(c, q, ENERGY)}`) },
  torn: {
    per: same('mm **arrachés**', 'mm **stripped**'),
    has: (c, q) => pick(c, `tu en **arraches** ${q.text} mm`, `you **strip** ${q.text} mm`),
  },
  mines: { per: noun('**Mine**', '**Mines**', '**Mine**', '**Mines**', true), has: (c, q) => pick(c, `au moins ${q.n} **Mines** explosent`, `at least ${q.n} **Mines** go off`) },
  hp: { per: same('PV perdu', 'HP lost'), has: (c, q) => my(c, [`tu en perds ${q.text}`, `il en perd ${q.text}`], [`you lose ${q.text}`, `it loses ${q.text}`]) },
  parts: { per: noun('**Pièce** dépensée', '**Pièces** dépensées', '**Part** spent', '**Parts** spent', true), has: (c, q) => pick(c, `tu dépenses ${nounFor(c, q, PARTS)}`, `you spend ${nounFor(c, q, PARTS)}`) },
};
/** Altérations comptées en mm, et celles qui se comptent à l'unité. */
const IN_MM: ReadonlySet<StatusId> = new Set<StatusId>(['visee', 'calibrage']);
const COUNTED: Partial<Record<StatusId, { fr: Forms; en: Forms }>> = {
  breche: { fr: ['Brèche', 'Brèches'], en: ['Breach', 'Breaches'] }, mine: { fr: ['Mine', 'Mines'], en: ['Mine', 'Mines'] },
};
function statusCounter(id: StatusId, mine: boolean): CounterText {
  const name = `**${STATUSES[id].name.fr}**`;
  const nameEn = `**${STATUSES[id].name.en}**`;
  const subject = (c: Ctx): string => (mine ? have(c) : `${targetWho(c).subj} ${pick(c, 'a', 'has')}`);
  const without = (c: Ctx): string => (mine ? my(c, ['tu n’as pas', 'il n’a pas'], ['you have no', 'it has no']) : `${targetWho(c).subj} ${pick(c, 'n’a pas', 'has no')}`);
  const mm = IN_MM.has(id), one = COUNTED[id];
  return {
    per: mm ? same(`mm ${de(name)}${mine ? '' : ' de la cible'}`, `mm of ${nameEn}${mine ? '' : ' on the target'}`)
      : one ? noun(`**${one.fr[0]}**${mine ? '' : ' sur la cible'}`, `**${one.fr[1]}**${mine ? '' : ' sur la cible'}`, `**${one.en[0]}**${mine ? '' : ' on the target'}`, `**${one.en[1]}**${mine ? '' : ' on the target'}`, true)
      : mine
        ? noun(`point ${de(name)}`, `points ${de(name)}`, `point of ${nameEn}`, `points of ${nameEn}`)
        : noun(`point ${de(name)} de la cible`, `points ${de(name)} de la cible`, `point of ${nameEn} on the target`, `points of ${nameEn} on the target`),
    has: (c, q) => `${subject(c)} ${q.text}${mm ? pick(c, ' mm de', ' mm of') : ''} ${one ? `**${one[c.lang][many(q.n, c.lang) ? 1 : 0]}**` : pick(c, name, nameEn)}`,
    none: (c) => `${without(c)} ${pick(c, name, nameEn)}`,
    some: (c) => `${subject(c)} ${pick(c, name, nameEn)}`,
  };
}
function counterText(c: Ctx, of: Counter): CounterText {
  if (of === 'x') return X_TEXT[c.x];
  if (of.startsWith('self:')) return statusCounter(of.slice(5) as StatusId, true);
  if (of.startsWith('target:')) return statusCounter(of.slice(7) as StatusId, false);
  return COUNTERS[of as keyof typeof COUNTERS];
}

type DynVal = Exclude<Val, number>;
/** « par carte en main », « par tranche de 2 Pièces ». Renvoie aussi le nombre à annoncer devant. */
function perPart(c: Ctx, v: DynVal): { n: number; per: string } {
  const forms = counterText(c, v.of).per[c.lang];
  const slice = v.per !== 0 && Math.abs(v.per) < 1 ? Math.round(1 / Math.abs(v.per)) : 1;
  // Les mm vont par tranches de 20 : « +3 par tranche de 20 mm » se lit mieux que « +1 par tranche de 7 mm ».
  const by20 = Math.abs(v.per) * 20;
  if (slice > 1 && forms[1].startsWith('mm') && by20 >= 1 && Math.abs(by20 - Math.round(by20)) < 1e-6) {
    return { n: Math.sign(v.per) * Math.round(by20), per: pick(c, `par tranche de 20 ${forms[1]}`, `for every 20 ${forms[1]}`) };
  }
  if (slice > 1) return { n: Math.sign(v.per), per: pick(c, `par tranche de ${slice} ${forms[1]}`, `for every ${slice} ${forms[1]}`) };
  return { n: v.per, per: pick(c, `par ${forms[0]}`, `per ${forms[0]}`) };
}
/**
 * « (maximum 26, 14 actuellement) ». La valeur courante est écrite sans balise : le texte garde ainsi les mêmes balises, dans
 * le même ordre, avec ou sans valeurs courantes, et l'interface peut les comparer une à une.
 */
function notes(c: Ctx, v: DynVal, now?: number): string {
  const list: string[] = [];
  if (v.max !== undefined) list.push(pick(c, `maximum ${num(v.max, 'fr')}`, `max ${num(v.max, 'en')}`));
  if (now !== undefined && now !== v.base) list.push(pick(c, `${num(now, 'fr')} actuellement`, `${num(now, 'en')} now`));
  return list.length > 0 ? ` (${list.join(', ')})` : '';
}

/**
 * Quantité rédigée. `lead` : la quantité elle-même (« 6 dégâts ») ; `more` : la part variable, à placer après les compléments
 * (« , +2 par carte en main »).
 */
interface Amount { lead: string; more: string }
function amount(c: Ctx, v: Val, tag: Tag, unit: Noun): Amount {
  const now = liveValue(c, tag);
  if (typeof v === 'number') return { lead: count(c, tag, now ?? v, unit), more: '' };
  const tail = notes(c, v, now);
  if (v.of === 'x' && v.per === 1 && !v.base && c.x === 'energy') return { lead: `X ${unit[c.lang][1]}`, more: tail };
  const { n, per } = perPart(c, v);
  if (v.base) {
    const step = (n < 0 ? '−' : '+') + tagged(c, tag, Math.abs(n));
    return { lead: count(c, tag, v.base, unit), more: `, ${step} ${per}${tail}` };
  }
  return { lead: count(c, tag, n, unit), more: ` ${per}${tail}` };
}
const whole = (a: Amount): string => a.lead + a.more;

// ─── Conditions ───────────────────────────────────────────────────────────────────────────────────
function counterCond(c: Ctx, of: Counter, gte: number | undefined, lte: number | undefined): string {
  const t = counterText(c, of);
  if (gte === undefined && lte === 1 && (of === 'cardsThisTurn' || (of === 'shotsThisTurn' && c.isShot))) {
    return of === 'cardsThisTurn'
      ? pick(c, 'c’est la première carte jouée ce tour', 'it is the first card played this turn')
      : pick(c, 'c’est ton premier Tir du tour', 'it is your first Shot this turn');
  }
  if (lte !== undefined && lte <= 0 && t.none) return t.none(c);
  if (gte === 1 && lte === undefined && t.some) return t.some(c);
  if (of === 'turn') {
    if (gte !== undefined && lte === undefined) return pick(c, `c’est au moins le tour ${gte}`, `it is turn ${gte} or later`);
    if (gte === undefined && lte !== undefined) return pick(c, `c’est au plus le tour ${lte}`, `it is turn ${lte} or earlier`);
    if (gte !== undefined && gte === lte) return pick(c, `c’est le tour ${gte}`, `it is turn ${gte}`);
  }
  const q: Quantity = gte !== undefined && lte !== undefined
    ? gte === lte
      ? { text: pick(c, `exactement ${gte}`, `exactly ${gte}`), n: gte }
      : { text: pick(c, `entre ${gte} et ${lte}`, `between ${gte} and ${lte}`), n: lte }
    : gte !== undefined
      ? { text: pick(c, `au moins ${gte}`, `at least ${gte}`), n: gte }
      : { text: pick(c, `au plus ${lte ?? 0}`, `at most ${lte ?? 0}`), n: lte ?? 0 };
  return t.has(c, q);
}
const INTENTS: Record<IntentKind, { fr: string; en: string; frNot: string; enNot: string }> = {
  attack: { fr: 's’apprête seulement à attaquer', en: 'intends only to attack', frNot: 'ne s’apprête pas à simplement attaquer', enNot: 'does not intend only to attack' },
  defend: { fr: 's’apprête à se défendre', en: 'intends to defend', frNot: 'ne s’apprête pas à se défendre', enNot: 'does not intend to defend' },
  buff: { fr: 's’apprête à s’améliorer', en: 'intends to buff', frNot: 'ne s’apprête pas à s’améliorer', enNot: 'does not intend to buff' },
  debuff: { fr: 's’apprête à saboter', en: 'intends to sabotage', frNot: 'ne s’apprête pas à saboter', enNot: 'does not intend to sabotage' },
  attackDebuff: { fr: 's’apprête à attaquer et saboter', en: 'intends to attack and sabotage', frNot: 'ne s’apprête pas à attaquer et saboter', enNot: 'does not intend to attack and sabotage' },
  attackDefend: { fr: 's’apprête à attaquer et se défendre', en: 'intends to attack and defend', frNot: 'ne s’apprête pas à attaquer et se défendre', enNot: 'does not intend to attack and defend' },
  summon: { fr: 's’apprête à appeler des renforts', en: 'intends to call reinforcements', frNot: 'ne s’apprête pas à appeler des renforts', enNot: 'does not intend to call reinforcements' },
  escape: { fr: 's’apprête à fuir', en: 'intends to flee', frNot: 'ne s’apprête pas à fuir', enNot: 'does not intend to flee' },
  stunned: { fr: 'est sonnée', en: 'is stunned', frNot: 'n’est pas sonnée', enNot: 'is not stunned' },
  unknown: { fr: 'cache ses intentions', en: 'hides its intent', frNot: 'ne cache pas ses intentions', enNot: 'does not hide its intent' },
};

/** Les trois intentions qui tirent. Réunies par `any`, elles se disent simplement « s'apprête à attaquer ». */
const ATTACKS: ReadonlySet<IntentKind> = new Set<IntentKind>(['attack', 'attackDebuff', 'attackDefend']);
function isAnyAttack(cs: readonly Cond[]): boolean {
  const kinds = new Set(cs.map((x) => (x.k === 'targetIntent' && ATTACKS.has(x.is) ? x.is : null)));
  return kinds.size === ATTACKS.size && !kinds.has(null);
}

/** Condition sans « si ». `not` : forme négative, poussée jusqu'aux feuilles. */
function condText(c: Ctx, cond: Cond, not = false): string {
  switch (cond.k) {
    case 'counter': {
      if (!not) return counterCond(c, cond.of, cond.gte, cond.lte);
      const parts: string[] = [];
      if (cond.gte !== undefined) parts.push(counterCond(c, cond.of, undefined, cond.gte - 1));
      if (cond.lte !== undefined) parts.push(counterCond(c, cond.of, cond.lte + 1, undefined));
      return parts.join(pick(c, ' ou ', ' or '));
    }
    case 'cardType': {
      const n = TYPE_NOUN[cond.is];
      return not
        ? pick(c, `ce n’est pas ${n.fem ? 'une' : 'un'} ${n.fr[0]}`, `it is not a ${n.en[0]}`)
        : pick(c, `c’est ${n.fem ? 'une' : 'un'} ${n.fr[0]}`, `it is a ${n.en[0]}`);
    }
    case 'cardCost': return `${pick(c, 'elle', 'it')} ${costText(c, cond.gte, cond.lte, not)}`;
    case 'stance': {
      // Deux postures seulement : ne pas être dans l'une, c'est être dans l'autre.
      const is = STANCE_NAME[not ? (cond.is === 'face' ? 'mobile' : 'face') : cond.is];
      return my(c, [`tu es en ${is.fr}`, `il est en ${is.fr}`], [`you are in ${is.en}`, `it is in ${is.en}`]);
    }
    case 'lastShot': {
      const shell = c.salvo.v ? pick(c, 'le dernier obus', 'the last shell') : pick(c, 'l’obus', 'the shell');
      const pierced = cond.is === 'pierce';
      return not
        ? pick(c, `${shell} n’a pas ${pierced ? 'percé' : 'ricoché'}`, `${shell} did not ${pierced ? 'pierce' : 'ricochet'}`)
        : pick(c, `${shell} a ${pierced ? 'percé' : 'ricoché'}`, `${shell} ${pierced ? 'pierced' : 'ricocheted'}`);
    }
    case 'targetIntent': { const i = INTENTS[cond.is]; return `${targetWho(c).subj} ${not ? pick(c, i.frNot, i.enNot) : pick(c, i.fr, i.en)}`; }
    case 'targetTouchedByAlly': {
      const w = targetWho(c).subj;
      return not
        ? pick(c, `aucun **allié** n’a touché ${w} ce tour`, `no **ally** has hit ${w} this turn`)
        : pick(c, `un **allié** a déjà touché ${w} ce tour`, `an **ally** has already hit ${w} this turn`);
    }
    case 'solo': return not ? pick(c, 'tu joues en coop', 'you are playing co-op') : pick(c, 'tu joues en solo', 'you are playing solo');
    case 'not': return condText(c, cond.c, !not);
    case 'all': return cond.cs.map((x) => condText(c, x, not)).join(not ? pick(c, ' ou ', ' or ') : pick(c, ' et ', ' and '));
    case 'any':
      if (isAnyAttack(cond.cs)) {
        return `${targetWho(c).subj} ${not ? pick(c, 'ne s’apprête pas à attaquer', 'does not intend to attack') : pick(c, 's’apprête à attaquer', 'intends to attack')}`;
      }
      return cond.cs.map((x) => condText(c, x, not)).join(not ? pick(c, ' et ', ' and ') : pick(c, ' ou ', ' or '));
  }
}
/** « si … » avec élision devant « il ». */
function ifText(c: Ctx, cond: Cond): string {
  if (c.lang === 'en') return `if ${condText(c, cond)}`;
  // « si l'obus a ricoché et que tu as joué… » : la conjonction se répète.
  const [t = '', ...more] = cond.k === 'all' ? cond.cs.map((x) => condText(c, x)) : [condText(c, cond)];
  const rest = more.map((x) => ` et ${/^\**[aeiouéèêâîôû]/i.test(x) ? `qu’${x}` : `que ${x}`}`).join('');
  return `${/^ils?\b/.test(t) ? `s’${t}` : `si ${t}`}${rest}`;
}
function costText(c: Ctx, gte: number | undefined, lte: number | undefined, not: boolean): string {
  if (not) {
    if (gte !== undefined && lte === undefined) return costText(c, undefined, gte - 1, false);
    if (lte !== undefined && gte === undefined) return costText(c, lte + 1, undefined, false);
    return pick(c, `ne coûte pas ${gte ?? 0} à ${lte ?? 0}`, `does not cost ${gte ?? 0} to ${lte ?? 0}`);
  }
  if (gte !== undefined && lte !== undefined) return gte === lte ? pick(c, `coûte ${gte}`, `costs ${gte}`) : pick(c, `coûte entre ${gte} et ${lte}`, `costs ${gte} to ${lte}`);
  if (lte !== undefined) return lte <= 0 ? pick(c, 'coûte 0', 'costs 0') : pick(c, `coûte ${lte} ou moins`, `costs ${lte} or less`);
  return pick(c, `coûte ${gte ?? 0} ou plus`, `costs ${gte ?? 0} or more`);
}

/** Condition portant seulement sur la carte (« un Tir qui coûte 2 ou plus »), pour alléger les déclencheurs de carte. */
interface CardFilter { types: CardType[]; notTypes: CardType[]; cost?: { gte?: number; lte?: number; not: boolean } }
function cardFilter(cond: Cond): CardFilter | null {
  switch (cond.k) {
    case 'cardType': return { types: [cond.is], notTypes: [] };
    case 'cardCost': return { types: [], notTypes: [], cost: { gte: cond.gte, lte: cond.lte, not: false } };
    case 'not': return cond.c.k === 'cardType' ? { types: [], notTypes: [cond.c.is] } : null;
    case 'any': {
      const types = cond.cs.map((x) => (x.k === 'cardType' ? x.is : null));
      return types.every((x) => x !== null) ? { types: types as CardType[], notTypes: [] } : null;
    }
    default: return null;
  }
}
/** Sépare ce qui décrit la carte du reste des conditions. */
function splitCardCond(cond: Cond | undefined): { filter: CardFilter; rest: Cond[] } {
  const filter: CardFilter = { types: [], notTypes: [] };
  const rest: Cond[] = [];
  for (const part of cond === undefined ? [] : cond.k === 'all' ? cond.cs : [cond]) {
    const f = cardFilter(part);
    const clash = f !== null && ((f.types.length > 0 && filter.types.length > 0) || (f.cost !== undefined && filter.cost !== undefined));
    if (f === null || clash) { rest.push(part); continue; }
    filter.types.push(...f.types);
    filter.notTypes.push(...f.notTypes);
    if (f.cost) filter.cost = f.cost;
  }
  return { filter, rest };
}
function cardPhrase(c: Ctx, f: CardFilter, plural: boolean): string {
  const at = plural ? 1 : 0;
  const art = (n: Noun): string => (plural ? '' : pick(c, n.fem ? 'une ' : 'un ', 'a '));
  const kinds = f.types.length > 0 ? f.types.map((t) => TYPE_NOUN[t]) : [CARD];
  let text = kinds.map((n) => art(n) + n[c.lang][at]).join(pick(c, ' ou ', ' or '));
  if (f.notTypes.length > 0) {
    text += pick(c, ' autre', ' other than ') + (c.lang === 'fr' ? (plural ? 's qu’' : ' qu’') : '')
      + f.notTypes.map((t) => pick(c, `${TYPE_NOUN[t].fem ? 'une' : 'un'} ${TYPE_NOUN[t].fr[0]}`, `a ${TYPE_NOUN[t].en[0]}`)).join(pick(c, ' ou ', ' or '));
  }
  if (f.cost) text += ` ${pick(c, 'qui', 'that')} ${costText(c, f.cost.gte, f.cost.lte, f.cost.not)}`;
  return text;
}

// ─── Déclencheurs ─────────────────────────────────────────────────────────────────────────────────
/** Ce que valent « target » et 'x' dans les effets d'un hook. */
function hookCtx(c: Ctx, on: Trigger): Ctx {
  const target: TargetIs = on === 'pierce' || on === 'ricochet' || on === 'crossfire' || on === 'tear' || on === 'mine' ? 'hit'
    : on === 'pierced' || on === 'deflect' || on === 'hpLost' ? 'shooter'
      : on === 'kill' ? 'killed' : on === 'cardPlayed' ? 'card' : 'enemy';
  const late = on === 'turnEnd' ? 'energyAndDraw' : on === 'pierced' || on === 'deflect' ? 'energy' : 'none';
  return { ...c, target, implicit: false, late, x: on === 'tear' ? 'torn' : on === 'hpLost' ? 'hp' : on === 'mine' ? 'mines' : c.x };
}
function whenText(c: Ctx, on: Trigger, card: string): string {
  switch (on) {
    case 'combatStart': return pick(c, 'au début du combat', 'at the start of combat');
    case 'turnStart': return my(c, ['au début de ton tour', 'au début de son tour'], ['at the start of your turn', 'at the start of its turn']);
    case 'turnEnd': return my(c, ['à la fin de ton tour', 'à la fin de son tour'], ['at the end of your turn', 'at the end of its turn']);
    case 'combatWon': return pick(c, 'quand tu gagnes un combat', 'when you win a combat');
    case 'cardPlayed': return my(c, [`quand tu joues ${card}`, `quand un joueur joue ${card}`], [`when you play ${card}`, `when a player plays ${card}`]);
    case 'pierce': return my(c, ['quand un de tes obus perce', 'quand un de ses obus perce'], ['when one of your shells pierces', 'when one of its shells pierces']);
    case 'ricochet': return my(c, ['quand un de tes obus ricoche', 'quand un de ses obus ricoche'], ['when one of your shells ricochets', 'when one of its shells ricochets']);
    case 'pierced': return my(c, ['quand un obus te perce', 'quand un obus le perce'], ['when a shell pierces you', 'when a shell pierces it']);
    case 'deflect': return my(c, ['quand un obus ricoche sur toi', 'quand un obus ricoche sur lui'], ['when a shell ricochets off you', 'when a shell ricochets off it']);
    case 'kill': return my(c, ['quand tu détruis un ennemi', 'quand il détruit un tank'], ['when you destroy an enemy', 'when it destroys a tank']);
    case 'tear': return my(c, ['quand tu **arraches** du **Blindage**', 'quand il **arrache** du **Blindage**'], ['when you **strip** **Armor**', 'when it **strips** **Armor**']);
    case 'mine': return pick(c, 'quand tes **Mines** explosent', 'when your **Mines** go off');
    case 'hpLost': return my(c, ['quand tu perds des PV', 'quand il perd des PV'], ['when you lose HP', 'when it loses HP']);
    case 'platingGained': return my(c, ['quand tu gagnes du **Renfort**', 'quand il gagne du **Renfort**'], ['when you gain **Plating**', 'when it gains **Plating**']);
    case 'exhausted': return my(c, [`quand tu **épuises** ${card}`, `quand un joueur **épuise** ${card}`], [`when you **exhaust** ${card}`, `when a player **exhausts** ${card}`]);
    case 'shuffled': return pick(c, 'quand ta défausse est remélangée dans ta pioche', 'when your discard pile is reshuffled into your draw pile');
    case 'potionUsed': return my(c, ['quand tu utilises un ravitaillement', 'quand un joueur utilise un ravitaillement'], ['when you use a supply', 'when a player uses a supply']);
    case 'crossfire': return my(c, ['quand tu profites d’un **tir croisé**', 'quand il profite d’un **tir croisé**'], ['when you land a **crossfire**', 'when it lands a **crossfire**']);
    case 'allyDown': return my(c, ['quand un **allié** est mis hors combat', 'quand un autre ennemi est détruit'], ['when an **ally** is knocked out', 'when another enemy is destroyed']);
  }
}
/** « tous les 3 ricochets » ; null si la tournure n'existe pas pour ce déclencheur. */
function everyText(c: Ctx, on: Trigger, n: number, cards: string, cardsFem: boolean): string | null {
  const all = (fem: boolean): string => pick(c, fem ? `toutes les ${n}` : `tous les ${n}`, `every ${n}`);
  switch (on) {
    case 'turnStart': case 'turnEnd': return `${whenText(c, on, '')}, ${all(false)} ${pick(c, 'tours', 'turns')}`;
    case 'combatStart': return `${whenText(c, on, '')}, ${all(false)} ${pick(c, 'combats', 'combats')}`;
    case 'combatWon': return `${all(false)} ${pick(c, 'combats gagnés', 'combats won')}`;
    case 'cardPlayed': return `${all(cardsFem)} ${cards} ${pick(c, cardsFem ? 'jouées' : 'joués', 'played')}`;
    case 'exhausted': return `${all(cardsFem)} ${cards} ${pick(c, cardsFem ? '**épuisées**' : '**épuisés**', '**exhausted**')}`;
    case 'pierce': return `${all(true)} ${pick(c, '**perforations**', '**pierces**')}`;
    case 'ricochet': return `${all(false)} ${pick(c, '**ricochets**', '**ricochets**')}`;
    case 'kill': return `${all(false)} ${pick(c, 'ennemis détruits', 'enemies destroyed')}`;
    case 'crossfire': return `${all(false)} ${pick(c, '**tirs croisés**', '**crossfires**')}`;
    case 'potionUsed': return `${all(false)} ${pick(c, 'ravitaillements utilisés', 'supplies used')}`;
    default: return null;
  }
}
/** Pouvoir qui sert une seule fois, dès la prochaine occasion. Avec une condition, il attendrait qu'elle soit remplie. */
const isNextTurnOnly = (h: Hook): boolean => h.perCombat === 1 && !h.if && !h.every && h.onTurn === undefined && (h.on === 'turnStart' || h.on === 'turnEnd');
const ordinal = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
/** Têtes d'un hook : « une fois par tour, quand un de tes obus ricoche », « si … ». `next` : pouvoir posé pendant le tour. */
function hookHeads(c: Ctx, hook: Hook, next: boolean): string[] {
  const inner = hookCtx(c, hook.on);
  const aboutCard = hook.on === 'cardPlayed' || hook.on === 'exhausted';
  const { filter, rest } = aboutCard
    ? splitCardCond(hook.if)
    : { filter: { types: [], notTypes: [] } as CardFilter, rest: hook.if ? [hook.if] : [] };
  const heads: string[] = [];
  if (next && isNextTurnOnly(hook)) {
    heads.push(hook.on === 'turnStart'
      ? my(c, ['au début de ton prochain tour', 'au début de son prochain tour'], ['at the start of your next turn', 'at the start of its next turn'])
      : my(c, ['à la fin de ce tour', 'à la fin de son tour'], ['at the end of this turn', 'at the end of its turn']));
    return heads;
  }
  // Un hook présent dès le départ, sans condition et limité à une fois par combat, tombe toujours au premier tour.
  const onTurn = hook.onTurn ?? (isNextTurnOnly(hook) ? 1 : undefined);
  const times2 = (n: number, fr: string, en: string): string => (n === 1
    ? pick(c, `une fois par ${fr}`, `once per ${en}`)
    : pick(c, `jusqu’à ${n} fois par ${fr}`, `up to ${n} times per ${en}`));
  if (hook.perTurn !== undefined) heads.push(times2(hook.perTurn, 'tour', 'turn'));
  if (hook.perCombat !== undefined && hook.on !== 'combatStart' && hook.on !== 'combatWon' && onTurn === undefined) heads.push(times2(hook.perCombat, 'combat', 'combat'));
  if (onTurn !== undefined && (hook.on === 'turnStart' || hook.on === 'turnEnd')) {
    const start = hook.on === 'turnStart';
    heads.push(onTurn === 1
      ? pick(c, `${start ? 'au début' : 'à la fin'} du premier tour`, `at the ${start ? 'start' : 'end'} of the first turn`)
      : pick(c, `${start ? 'au début' : 'à la fin'} du tour ${onTurn}`, `at the ${start ? 'start' : 'end'} of turn ${onTurn}`));
  } else {
    const every = hook.every !== undefined && hook.every > 1 ? hook.every : 0;
    const fem = filter.types.length > 0 ? filter.types.every((t) => TYPE_NOUN[t].fem) : true;
    const special = every ? everyText(c, hook.on, every, cardPhrase(c, filter, true), fem) : null;
    if (special !== null) heads.push(special);
    else {
      const when = whenText(c, hook.on, cardPhrase(c, filter, false));
      if (every && c.lang === 'en') heads.push(`every ${ordinal(every)} time ${when.replace(/^when /, '')}`);
      else if (every) heads.push(`une fois sur ${every}`, when);
      else heads.push(when);
    }
  }
  if (rest.length > 0) heads.push(ifText(inner, rest.length === 1 && rest[0] ? rest[0] : { k: 'all', cs: rest }));
  return heads;
}
function hookSentences(c: Ctx, hook: Hook, heads: readonly string[] = [], next = false): string[] {
  return effectSentences(hookCtx(c, hook.on), hook.do, [...heads, ...hookHeads(c, hook, next)]);
}

// ─── Effets ───────────────────────────────────────────────────────────────────────────────────────
/** Une proposition simple. Deux voisines de même `key` fusionnent : « gagne 7 Renfort et 2 Visée ». */
interface Clause { text: string; key?: string; head?: string; item?: string; tail?: string; after?: string[] }

const quote = (c: Ctx, name: L10n, upgraded = false): string => pick(c, `« ${name.fr} »${upgraded ? ' **peinte**' : ''}`, `${upgraded ? '**painted** ' : ''}“${name.en}”`);
const cardName = (id: string): L10n => CARDS[id]?.name ?? { fr: id, en: id };
const relicName = (id: string): L10n => RELICS[id]?.name ?? { fr: id, en: id };
const potionName = (id: string): L10n => POTIONS[id]?.name ?? { fr: id, en: id };
const enemyName = (id: string): L10n => ENEMIES[id]?.name ?? { fr: id, en: id };

function merged(head: string, item: string, tail = '', key = `${head}|${tail}`): Clause {
  return { text: `${head} ${item}${tail}`, key, head, item, tail };
}
function gain(c: Ctx, to: To, a: Amount): Clause {
  const head = act(c, V.gain, to);
  // « un allié » puis « cet allié » : la clé ignore cette nuance pour laisser fusionner.
  return a.more === '' ? merged(head, a.lead, '', `gain:${to}:${c.target}`) : { text: `${head} ${whole(a)}` };
}

function shotClause(c: Ctx, e: Extract<Effect, { op: 'shot' }>, inline: boolean): Clause {
  const to = e.to ?? 'target';
  const hits = e.hits ?? 1;
  const single = hits === 1;
  c.salvo.v = !single;
  const dmg = equalDamage(c, e.dmg) ?? amount(c, e.dmg, 'dmg', DAMAGE);
  const lead = c.live?.first?.[c.seen.pen];
  const penNow = liveValue(c, 'pen');
  const named = to === 'target' ? (c.implicit ? null : targetWho(c)) : whoIs(c, to);

  let pen: string;
  if (typeof e.pen === 'number') pen = `PEN ${tagged(c, 'pen', penNow ?? e.pen)} mm`;
  else {
    const equal = counterText(c, e.pen.of).equal;
    const { n, per } = perPart(c, e.pen);
    if (!e.pen.base && e.pen.per === 1 && equal) pen = pick(c, `PEN égale ${toThe(equal(c))}`, `PEN equal to ${equal(c)}`);
    else if (e.pen.base) pen = `PEN ${tagged(c, 'pen', e.pen.base)} mm, ${n < 0 ? '−' : '+'}${tagged(c, 'pen', Math.abs(n))} mm ${per}`;
    else pen = `PEN ${tagged(c, 'pen', n)} mm ${per}`;
    pen += notes(c, e.pen, penNow);
  }

  let text: string;
  const forced = e.mods?.force;
  if (forced === 'pierce') pen = '';
  else if (typeof lead === 'number') pen += pick(c, ` (1er obus : ${num(lead, 'fr')} mm)`, ` (1st shell: ${num(lead, 'en')} mm)`);
  const withPen = pen === '' ? '' : `, ${pen}`;
  if (forced === 'ricochet') {
    // Un obus qui ne perce jamais n'inflige rien : ni dégâts ni PEN à annoncer.
    const n = typeof hits === 'number' ? hits : null;
    const at = named ? pick(c, ` sur ${named.subj}`, ` at ${named.subj}`) : '';
    const qty = n !== null ? count(c, null, n, SHELL) : whole(amount(c, hits, null, SHELL));
    text = `${act(c, V.fire)} ${qty}${at} ${pick(c, single ? 'qui ricoche toujours' : 'qui ricochent toujours', single ? 'that always ricochets' : 'that always ricochet')}`;
  } else if (single) {
    const at = named ? ` ${named.to}` : '';
    text = `${act(c, V.deal)} ${dmg.lead}${at}${dmg.more}${withPen}`;
  } else {
    // « tire 3 obus de 4 dégâts », « tire X obus de … », « tire 1 obus …, +1 obus par ricochet ce tour »
    let lead: string;
    let more = '';
    if (typeof hits === 'number') lead = count(c, null, hits, SHELL);
    else if (hits.of === 'x' && c.x === 'energy') {
      const k = hits.per === 1 ? 'X' : `${num(hits.per, c.lang)}X`;
      lead = `${k}${hits.base ? `+${hits.base}` : ''} ${SHELL[c.lang][1]}${notes(c, hits)}`;
    } else {
      const { n, per } = perPart(c, hits);
      if (hits.base) { lead = count(c, null, hits.base, SHELL); more = `, +${count(c, null, n, SHELL)} ${per}${notes(c, hits)}`; }
      else lead = `${count(c, null, n, SHELL)} ${per}${notes(c, hits)}`;
    }
    const bare = typeof hits !== 'number' && !hits.base && hits.of !== 'x';
    if (c.lang === 'fr') {
      const at = to === 'randomFoe' ? '' : named ? ` ${named.plural ? (c.pov === 'foe' ? 'sur chaque joueur' : 'sur chaque ennemi') : `sur ${named.subj}`}` : '';
      const spread = to === 'randomFoe' ? `, chacun sur ${c.pov === 'foe' ? 'un joueur' : 'un ennemi'} au hasard` : '';
      text = bare
        ? `${act(c, V.fire)} ${lead}${at}${spread} (${whole(dmg)}${withPen})`
        : `${act(c, V.fire)} ${lead} de ${dmg.lead}${at}${dmg.more}${withPen}${more}${spread}`;
    } else {
      const at = to === 'randomFoe' ? ` at random ${c.pov === 'foe' ? 'players' : 'enemies'}` : named ? ` at ${named.plural ? (c.pov === 'foe' ? 'each player' : 'each enemy') : named.subj}` : '';
      text = bare
        ? `${act(c, V.fire)} ${lead}${at} (${whole(dmg)}${withPen})`
        : `${act(c, V.fire)} ${lead}${at} for ${dmg.lead} each${dmg.more}${withPen}${more}`;
    }
  }
  const extras = modSentences(c, e.mods ?? {}, single);
  if (inline && extras.length > 0) return { text: `${text} (${extras.join(', ')})` };
  return { text, after: extras };
}
const toThe = (what: string): string => `à ${what}`.replace(/^à le /, 'au ');
/** « des dégâts égaux à ton Renfort » quand la formule est exactement le compteur. */
function equalDamage(c: Ctx, v: Val): Amount | null {
  if (typeof v === 'number' || v.base || v.per !== 1) return null;
  const equal = counterText(c, v.of).equal;
  return equal ? { lead: pick(c, `des dégâts égaux ${toThe(equal(c))}`, `damage equal to ${equal(c)}`), more: notes(c, v, liveValue(c, 'dmg')) } : null;
}
/** « +3 dégâts et +2 PEN », ou une chaîne vide. */
function bounceGains(c: Ctx, m: { bounceDmg?: number; bouncePen?: number }): string {
  const parts: string[] = [];
  if (m.bounceDmg) parts.push(`${signed(m.bounceDmg, c.lang)} ${DAMAGE[c.lang][many(m.bounceDmg, c.lang) ? 1 : 0]}`);
  if (m.bouncePen) parts.push(`${signed(m.bouncePen, c.lang)} mm`);
  return listOf(parts, c.lang);
}
/** Particularités d'un obus, en minuscules et sans point. */
function modSentences(c: Ctx, m: ShotMods, single: boolean): string[] {
  const out: string[] = [];
  const it = (fr1: string, frN: string, en1: string, enN: string): void => { out.push(pick(c, single ? fr1 : `ils ${frN}`, single ? en1 : `they ${enN}`)); };
  if (m.force === 'pierce') it('perce toujours', 'percent toujours', 'always pierces', 'always pierce');
  if (m.flank) it('frappe le **Flanc**', 'frappent le **Flanc**', 'hits the **Flank**', 'hit the **Flank**');
  if (m.ignorePlating) it('ignore le **Renfort**', 'ignorent le **Renfort**', 'ignores **Plating**', 'ignore **Plating**');
  if (m.through) it('**traverse** s’il perce', '**traversent** s’ils percent', '**overpenetrates** if it pierces', '**overpenetrate** if they pierce');
  if (m.bounces) {
    const n = m.bounces;
    const more = `can bounce ${n} more ${n === 1 ? 'time' : 'times'}`;
    if (n < 0) it('ne rebondit pas', 'ne rebondissent pas', 'does not bounce', 'do not bounce');
    else it(`peut rebondir ${n} fois de plus`, `peuvent rebondir ${n} fois de plus`, more, more);
  }
  if (m.bounceDmgPct !== undefined) {
    const n = m.bounceDmgPct;
    it(`garde ${n} % de ses dégâts en rebondissant`, `gardent ${n} % de leurs dégâts en rebondissant`,
      `keeps ${n}% of its damage when it bounces`, `keep ${n}% of their damage when they bounce`);
  }
  const perBounce = bounceGains(c, m);
  if (perBounce) out.push(`${perBounce} ${pick(c, 'à chaque rebond', 'on each bounce')}`);
  const tears = (n: number): string => `${pick(c, '**arrache**', '**strip**')} ${tagged(c, 'armor', n)}`;
  if (m.tearOnRicochet) out.push(`${tears(m.tearOnRicochet)} ${pick(c, 'mm de plus à chaque **ricochet**', 'mm more on each **ricochet**')}`);
  if (m.tearOnPierce) out.push(`${tears(m.tearOnPierce)} ${pick(c, 'mm à chaque **perforation**', 'mm on each **pierce**')}`);
  return out;
}

function armorClause(c: Ctx, n: Val, to: To, turn: boolean): Clause {
  const tail = turn
    ? to === 'self'
      ? my(c, [' jusqu’à ton prochain tour', ' jusqu’à son prochain tour'], [' until your next turn', ' until its next turn'])
      : pick(c, whoPlural(c, to) ? ' jusqu’à leur prochain tour' : ' jusqu’à son prochain tour', ' until their next turn')
    : pick(c, ' pour ce combat', ' this combat');
  if (typeof n === 'number' && n < 0) {
    const a = count(c, 'armor', -n, ARMOR);
    if (to === 'self') return { text: `${act(c, V.lose)} ${a}${tail}` };
    return { text: `${act(c, V.tear)} ${a}${fromWhom(c, to)}${turn ? tail : ''}` };
  }
  const a = amount(c, n, 'armor', ARMOR);
  return { text: `${act(c, V.gain, to)} ${whole(a)}${tail}` };
}
const whoPlural = (c: Ctx, to: Exclude<To, 'self'>): boolean => to !== 'target' && whoIs(c, to).plural;

const FEMININE: ReadonlySet<StatusId> = new Set<StatusId>(['puissance', 'visee', 'reparation', 'soudure', 'cadence']);
function statusClause(c: Ctx, id: StatusId, n: Val, to: To): Clause {
  const s = STATUSES[id];
  const one = COUNTED[id], unit = one ? noun(`**${one.fr[0]}**`, `**${one.fr[1]}**`, `**${one.en[0]}**`, `**${one.en[1]}**`, true)
    : IN_MM.has(id) ? same(`mm ${de(`**${s.name.fr}**`)}`, `mm of **${s.name.en}**`) : same(`**${s.name.fr}**`, `**${s.name.en}**`);
  if (typeof n === 'number' && n < 0) {
    const a = count(c, null, -n, unit);
    return { text: to === 'self' ? `${act(c, V.lose)} ${a}` : `${act(c, V.remove)} ${a}${fromWhom(c, to)}` };
  }
  if (to === 'self' && typeof n !== 'number' && n.of === `self:${id}` && n.per === 1 && !n.base) {
    const name = `**${s.name[c.lang]}**${notes(c, n)}`;
    const fem = FEMININE.has(id);
    return { text: my(c, [`double ${fem ? 'ta' : 'ton'} ${name}`, `double ${fem ? 'sa' : 'son'} ${name}`], [`double your ${name}`, `doubles its ${name}`]) };
  }
  if (to !== 'self' && typeof n !== 'number' && n.of === `target:${id}` && Number.isInteger(n.per) && !n.base && n.max === undefined) {
    // « double les Brèches de la cible », « triple l'Incendie de tous les ennemis »
    const w = whoIs(c, to), verb = n.per === 1 ? ['double', 'double'] : n.per === 2 ? ['triple', 'triple'] : [`multiplie par ${n.per + 1}`, `multiply by ${n.per + 1}`];
    const what = one ? `les **${one.fr[1]}**` : /^[AEIOUÉ]/.test(s.name.fr) ? `l’**${s.name.fr}**` : `${FEMININE.has(id) ? 'la' : 'le'} **${s.name.fr}**`;
    return { text: pick(c, `${verb[0]} ${what} ${w.of}`, `${verb[1]} ${w.poss} **${one ? one.en[1] : s.name.en}**`) };
  }
  if (id === 'mine' && to !== 'self') { const a = amount(c, n, null, unit); return { text: `${pick(c, 'pose', 'lay')} ${a.lead}${to === 'target' && c.implicit ? '' : pick(c, ` devant ${whoIs(c, to).subj}`, ` in front of ${whoIsQuiet(c, to).subj}`)}${a.more}` }; }
  const a = amount(c, n, null, unit);
  if (s.kind === 'buff') return gain(c, to, a);
  if (to === 'self') return a.more ? { text: `${act(c, V.suffer)} ${whole(a)}` } : merged(act(c, V.suffer), a.lead, '', 'suffer:self');
  const at = onto(c, to);
  return a.more ? { text: `${act(c, V.apply)} ${a.lead}${at}${a.more}` } : merged(act(c, V.apply), a.lead, at, `apply:${to}:${c.target}`);
}
/** « à la cible » / « from the target ». */
const fromWhom = (c: Ctx, to: Exclude<To, 'self'>): string => (to === 'target' && c.implicit ? '' : pick(c, ` ${whoIs(c, to).to}`, ` from ${whoIs(c, to).subj}`));

const PILE: Record<'hand' | 'draw' | 'discard' | 'exhaust', { fr: readonly [string, string]; en: string }> = {
  hand: { fr: ['ta main', 'main'], en: 'hand' }, draw: { fr: ['ta pioche', 'pioche'], en: 'draw pile' },
  discard: { fr: ['ta défausse', 'défausse'], en: 'discard pile' }, exhaust: { fr: ['tes cartes **épuisées**', 'cartes **épuisées**'], en: '**exhausted** cards' },
};
/** « toutes les cartes » au-delà de la taille maximale de la main. */
const ALL_CARDS = 10;

function handPickText(c: Ctx, e: Extract<Effect, { op: 'handPick' }>): string {
  const all = e.n >= ALL_CARDS;
  const prep = e.action === 'exhaust' || e.action === 'discard' || e.action === 'toDrawTop' ? 'from' : 'in';
  const rnd = e.random && !all ? pick(c, ' au hasard', '') : '';
  const cards = c.lang === 'fr'
    ? all ? 'toutes les cartes de ta main' : `${count(c, null, e.n, CARD)}${rnd} de ta main`
    : all ? `all cards ${prep} your hand` : `${e.n} ${e.random ? 'random ' : ''}${e.n > 1 ? 'cards' : 'card'} ${prep} your hand`;
  const plural = all || e.n > 1;
  switch (e.action) {
    case 'exhaust': return pick(c, `**épuise** ${cards}`, `**exhaust** ${cards}`);
    case 'discard': return pick(c, `défausse ${cards}`, `discard ${cards}`);
    case 'upgrade': return pick(c, `**peins** ${cards} pour ce combat`, `**paint** ${cards} for this combat`);
    case 'retain': return pick(c, `garde ${cards} à la fin du tour`, `keep ${cards} at the end of the turn`);
    case 'toDrawTop': return pick(c, `place ${cards} sur le dessus de ta pioche`, `put ${cards} on top of your draw pile`);
    case 'copy': return pick(c, `ajoute à ta main une copie de ${all ? 'chaque carte de ta main' : cards}`, `add a copy of ${cards} to your hand`);
    case 'free': return pick(c, `${cards} ${plural ? 'coûtent' : 'coûte'} 0 ce tour`, `${cards} ${plural ? 'cost' : 'costs'} 0 this turn`);
  }
}
function pilePickText(c: Ctx, e: Extract<Effect, { op: 'pilePick' }>): string {
  const n = e.type ? TYPE_NOUN[e.type] : CARD;
  const one = e.n === 1;
  const them = one ? (n.fem ? 'la' : 'le') : 'les';
  const from = pick(c, `${e.from === 'exhaust' ? 'parmi' : 'dans'} ${PILE[e.from].fr[0]}`, `from your ${PILE[e.from].en}`);
  return pick(c, `choisis ${count(c, null, e.n, n)} ${from} et prends-${them} en main`, `choose ${count(c, null, e.n, n)} ${from} and put ${one ? 'it' : 'them'} into your hand`);
}
const POOL_NAME: Record<'neutral' | 'malus' | 'token', L10n> = {
  neutral: { fr: 'du paquet neutre', en: 'from the neutral set' },
  malus: { fr: 'parmi les Pannes', en: 'from the Faults' },
  token: { fr: 'de l’établi', en: 'from the workbench' },
};
const poolName = (c: Ctx, pool: CardPool): string => {
  if (pool === 'neutral' || pool === 'malus' || pool === 'token') return POOL_NAME[pool][c.lang];
  const name = TANKS[pool]?.name[c.lang] ?? pool;
  return pick(c, `du paquet ${name}`, `from the ${name} set`);
};
function discoverText(c: Ctx, e: Extract<Effect, { op: 'discover' }>): string {
  const faults = e.pool === 'malus';
  const n = faults ? TYPE_NOUN.malus : e.type ? TYPE_NOUN[e.type] : CARD;
  const from = faults ? '' : ` ${poolName(c, e.pool)}`;
  const free = e.free ? pick(c, ` ; ${n.fem ? 'elle' : 'il'} coûte 0 ce tour`, '; it costs 0 this turn') : '';
  return pick(c,
    `choisis ${n.fem ? 'une' : 'un'} ${n.fr[0]} parmi 3${from} et prends-${n.fem ? 'la' : 'le'} en main${free}`,
    `choose 1 of 3 ${n.en[1]}${from} and put it into your hand${free}`);
}
function addCardText(c: Ctx, e: Extract<Effect, { op: 'addCard' }>): string {
  const to = e.to ?? (c.pov === 'foe' ? 'target' : 'self');
  const name = quote(c, cardName(e.card), e.upgraded);
  const n = e.n ?? 1;
  const pile = PILE[e.where];
  let where: string;
  if (to === 'self') where = pick(c, `dans ${pile.fr[0]}`, `to your ${pile.en}`);
  else if (to === 'foes') where = pick(c, `dans la ${pile.fr[1]} de chaque joueur`, `to each player’s ${pile.en}`);
  else { const w = targetWho(c); where = pick(c, `dans la ${pile.fr[1]} ${w.of}`, `to ${w.poss} ${pile.en}`); }
  return pick(c, `ajoute ${n} ${name} ${where}`, `${act(c, V.add)} ${n} ${name} ${where}`);
}

/** Un ennemi qui perd autant de PV d'un coup s'autodétruit. */
const SELF_DESTRUCT = 90;
/** Proposition d'un effet simple ; null si l'effet a sa propre structure (voir effectSentences). */
function clause(c: Ctx, e: Effect, inline: boolean): Clause | null {
  switch (e.op) {
    case 'shot': return shotClause(c, e, inline);
    case 'damage': {
      const direct = noun('dégât **direct**', 'dégâts **directs**', '**direct** damage', '**direct** damage');
      const a = amount(c, e.n, 'dmg', direct);
      const pure = e.pure ? pick(c, ', sans passer par le **Renfort**', ', bypassing **Plating**') : '';
      if (e.to === 'self') return { text: `${act(c, V.take)} ${whole(a)}${pure}` };
      return { text: `${act(c, V.deal)} ${a.lead}${onto(c, e.to)}${a.more}${pure}` };
    }
    case 'plating': {
      if (e.to === 'self' && typeof e.n !== 'number' && e.n.of === 'plating' && e.n.per === 1 && !e.n.base) return { text: pick(c, 'double ton **Renfort**', 'double your **Plating**') };
      if (typeof e.n === 'number' && e.n < 0) return { text: `${act(c, V.lose, e.to)} ${count(c, 'plating', -e.n, PLATING)}` };
      return gain(c, e.to, amount(c, e.n, 'plating', PLATING));
    }
    case 'armor':
      if (e.to === 'self' && typeof e.n !== 'number' && e.n.of === 'armor' && e.n.per === 1) return { text: pick(c, `double ton **Blindage**${e.dur === 'turn' ? ' jusqu’à ton prochain tour' : ' pour ce combat'}`, `double your **Armor** ${e.dur === 'turn' ? 'until your next turn' : 'this combat'}`) };
      return armorClause(c, e.n, e.to, e.dur === 'turn');
    case 'tear': {
      const a = amount(c, e.n, 'armor', ARMOR);
      if (e.to === 'self') return { text: `${act(c, V.lose)} ${whole(a)}${pick(c, ' pour ce combat', ' this combat')}` };
      if (typeof e.n !== 'number' && e.n.of === 'targetArmor' && e.n.per >= 1 && e.n.max === undefined) {
        const w = whoIs(c, e.to);
        return { text: `${act(c, V.tear)} ${pick(c, `tout le **Blindage** ${w.of}`, `all of ${w.poss} **Armor**`)}` };
      }
      return { text: `${act(c, V.tear)} ${a.lead}${fromWhom(c, e.to)}${a.more}` };
    }
    case 'status': return statusClause(c, e.id, e.n, e.to);
    case 'cleanse': return e.to === 'self'
      ? { text: `${act(c, V.remove)} ${my(c, ['toutes tes altérations négatives', 'toutes ses altérations négatives'], ['all your negative statuses', 'all its negative statuses'])}` }
      : { text: `${act(c, V.remove)} ${pick(c, 'toutes les altérations négatives', 'all negative statuses')} ${pick(c, whoIs(c, e.to).of, `from ${whoIsQuiet(c, e.to).subj}`)}` };
    case 'heal': return { text: `${act(c, V.recover, e.to)} ${whole(amount(c, e.n, null, HP))}` };
    case 'loseHp':
      if (c.pov === 'foe' && typeof e.n === 'number' && e.n >= SELF_DESTRUCT) return { text: pick(c, 'se détruit', 'destroys itself') };
      return { text: `${act(c, V.lose)} ${whole(amount(c, e.n, null, HP))}` };
    case 'draw': {
      const later = c.late === 'energyAndDraw' ? pick(c, ' au tour suivant', ' next turn') : '';
      if (typeof e.n === 'number' && e.n < 0) {
        const cards = noun('carte en moins', 'cartes en moins', 'fewer card', 'fewer cards');
        return { text: `${act(c, V.draw, e.to ?? 'self')} ${count(c, null, -e.n, cards)}${pick(c, ' au tour suivant', ' next turn')}` };
      }
      return { text: `${act(c, V.draw, e.to ?? 'self')} ${whole(amount(c, e.n, null, CARD))}${later}` };
    }
    case 'energy': {
      if (typeof e.n === 'number' && e.n < 0) return { text: `${act(c, V.lose, e.to ?? 'self')} ${count(c, 'energy', -e.n, ENERGY)}` };
      const a = amount(c, e.n, 'energy', ENERGY);
      if (c.late !== 'none') return { text: `${act(c, V.gain, e.to ?? 'self')} ${whole(a)}${pick(c, ' au tour suivant', ' next turn')}` };
      return gain(c, e.to ?? 'self', a);
    }
    case 'parts': {
      if (typeof e.n === 'number' && e.n < 0) return { text: `${act(c, V.lose)} ${count(c, 'part', -e.n, PARTS)}` };
      return gain(c, 'self', amount(c, e.n, 'part', PARTS));
    }
    case 'addCard': return { text: addCardText(c, e) };
    case 'handPick': return { text: handPickText(c, e) };
    case 'pilePick': return { text: pilePickText(c, e) };
    case 'discover': return { text: discoverText(c, e) };
    case 'stance': return { text: my(c, [`passe en ${STANCE_NAME[e.is].fr}`, `passe en ${STANCE_NAME[e.is].fr}`], [`switch to ${STANCE_NAME[e.is].en}`, `switches to ${STANCE_NAME[e.is].en}`]) };
    case 'turret': {
      const T = TURRET_TEXTS[e.kind], n = e.n ?? 1, level = typeof e.level === 'number' ? e.level : TURRET[e.kind].level;
      const what = pick(c, `${n === 1 ? 'une' : n} **${n === 1 ? T.name.fr : T.name.fr.replace('Tourelle', 'Tourelles')}**`, `${n === 1 ? 'a' : n} **${T.name.en}${n === 1 ? '' : 's'}**`);
      const grade = e.level !== undefined && typeof e.level !== 'number' ? `, ${pick(c, 'niveau', 'level')} ${whole(amount(c, e.level, null, same('', ''))).trim()}` : '';
      const at = n > 1 || (typeof e.level === 'number' && !grade) ? pick(c, ` de niveau ${level}`, ` at level ${level}`) : '';
      return { text: `${pick(c, 'pose', 'deploy')} ${what}${at}${grade}${n === 1 && !grade ? pick(c, ` : à la fin de ton tour, elle ${T.does(level).fr} (${T.grows.fr})`, `: at the end of your turn, it ${T.does(level).en} (${T.grows.en})`) : ''}` };
    }
    case 'turretGrow': {
      const all = e.kind ? pick(c, `tes **${TURRET_TEXTS[e.kind].name.fr.replace('Tourelle', 'Tourelles')}**`, `your **${TURRET_TEXTS[e.kind].name.en}s**`) : pick(c, 'tes **Tourelles**', 'your **Turrets**');
      if (e.times) return { text: pick(c, `double le niveau de ${all}`, `double the level of ${all}`) };
      const a = amount(c, e.n, null, noun('niveau', 'niveaux', 'level', 'levels'));
      return { text: pick(c, `${all} gagnent ${whole(a)}`, `${all} gain ${whole(a)}`) };
    }
    case 'turretFire': return { text: pick(c, `${e.kind ? `tes **${TURRET_TEXTS[e.kind].name.fr.replace('Tourelle', 'Tourelles')}**` : 'tes **Tourelles**'} tirent tout de suite`, `${e.kind ? `your **${TURRET_TEXTS[e.kind].name.en}s**` : 'your **Turrets**'} fire right away`) };
    case 'detonate': return { text: pick(c, `fais exploser les **Mines** ${e.to === 'target' ? 'de la cible' : 'de tous les ennemis'}`, `set off ${e.to === 'target' ? 'the target’s' : 'all'} **Mines**`) };
    case 'summon': {
      const n = e.n ?? 1;
      const name = enemyName(e.enemy)[c.lang];
      return { text: `${act(c, V.summon)} ${pick(c, 'en renfort', '')} : ${n > 1 ? `${n} × ` : ''}${name}`.replace(/ +/g, ' ').replace(c.lang === 'en' ? ' :' : '\u0000', ':') };
    }
    case 'escape': return { text: `${act(c, V.escape)} ${pick(c, 'le combat', 'the fight')}` };
    case 'spendParts': case 'spendAllParts': case 'power': case 'mod': case 'if': case 'repeat': return null;
  }
}
/** Comme whoIs, sans marquer l'allié comme déjà nommé (seconde lecture du même destinataire). */
function whoIsQuiet(c: Ctx, to: Exclude<To, 'self'>): Who {
  return whoIs({ ...c, allyNamed: { v: false } }, to);
}

/** « a, b et c », ou « a, puis b » quand un élément contient déjà une liste. */
function chain(c: Ctx, items: readonly string[]): string {
  const complex = items.length > 1 && items.some((i) => /,| (et|and|puis|then) /.test(i));
  return complex ? items.join(pick(c, ', puis ', ', then ')) : listOf(items, c.lang);
}
/** Assemble une phrase : « Tête, tête : a, b et c. » */
function sentence(c: Ctx, heads: readonly string[], items: readonly string[]): string {
  const body = unmark(chain(c, items));
  const text = heads.length > 0 ? `${heads.join(', ')}${pick(c, ' : ', ': ')}${body}` : body;
  return `${capital(text)}.`;
}
/** Fusionne les propositions voisines de même clé, puis celles qui partagent un sujet nommé (« un allié gagne … et pioche … »). */
function mergeClauses(clauses: readonly Clause[], c: Ctx): Clause[] {
  const out: { texts: string[]; after?: string[] }[] = [];
  for (const cl of mergeItems(clauses, c.lang)) {
    const prev = out[out.length - 1];
    if (prev && !prev.after?.length && sameSubject(prev.texts[0] ?? '', cl.text)) {
      prev.texts.push(cl.text.replace(SUBJECT, ''));
      if (cl.after) prev.after = cl.after;
    } else out.push({ texts: [cl.text], ...(cl.after ? { after: cl.after } : {}) });
  }
  return out.map((o) => ({ text: chain(c, o.texts), ...(o.after ? { after: o.after } : {}) }));
}
function mergeItems(clauses: readonly Clause[], lang: Lang): Clause[] {
  const out: (Clause & { items?: string[] })[] = [];
  for (const cl of clauses) {
    const prev = out[out.length - 1];
    if (prev?.items && cl.key !== undefined && prev.key === cl.key && cl.item !== undefined && !prev.after?.length) {
      prev.items.push(cl.item);
      prev.text = `${prev.head ?? ''} ${listOf(prev.items, lang)}${prev.tail ?? ''}`;
    } else out.push(cl.key !== undefined && cl.item !== undefined ? { ...cl, items: [cl.item] } : { ...cl });
  }
  return out;
}

/** Phrases complètes d'une liste d'effets, précédées des têtes héritées. */
function effectSentences(c: Ctx, effects: readonly Effect[], heads: readonly string[] = []): string[] {
  const out: string[] = [];
  let run: Clause[] = [];
  const inline = heads.length > 0;
  const flush = (): void => {
    const clauses = mergeClauses(run, c);
    run = [];
    if (clauses.length === 0) return;
    if (inline) out.push(sentence(c, heads, clauses.map((x) => x.text)));
    else for (const x of clauses) out.push(sentence(c, [], [x.text]), ...(x.after ?? []).map((s) => sentence(c, [], [s])));
  };
  const branch = (head: string, body: readonly Effect[], ctx: Ctx = c): void => {
    if (body.length > 0) out.push(...effectSentences(ctx, body, [...heads, head]));
  };
  for (const e of effects) {
    const cl = clause(c, e, inline);
    if (cl) {
      run.push(cl);
      if (e.op === 'shot' && (e.onPierce?.length || e.onRicochet?.length || e.onKill?.length)) {
        flush();
        const hit: Ctx = { ...c, target: 'hit', implicit: true };
        branch(pick(c, 'à chaque **perforation**', 'on each **pierce**'), e.onPierce ?? [], hit);
        branch(pick(c, 'à chaque **ricochet**', 'on each **ricochet**'), e.onRicochet ?? [], hit);
        // Un seul obus de joueur peut en détruire plusieurs, en les traversant.
        branch(c.pov === 'you' ? pick(c, 'à chaque ennemi détruit', 'for each enemy destroyed')
          : (e.hits ?? 1) === 1 && e.to !== 'foes' ? pick(c, 'si l’obus détruit un tank', 'if the shell destroys a tank') : pick(c, 'à chaque tank détruit', 'for each tank destroyed'),
        e.onKill ?? [], { ...c, target: 'killed', implicit: false });
      }
      continue;
    }
    flush();
    switch (e.op) {
      case 'if':
        branch(ifText(c, e.c), e.then);
        // Après une autre tête, « sinon » se lit mal : on énonce la condition contraire.
        branch(inline && e.then.length > 0 ? ifText(c, { k: 'not', c: e.c }) : e.then.length > 0 ? pick(c, 'sinon', 'otherwise') : ifText(c, { k: 'not', c: e.c }), e.else ?? []);
        break;
      case 'spendParts': {
        const cost = count(c, 'part', e.n, PARTS);
        branch(pick(c, `si tu as ${cost}, dépense-${e.n > 1 ? 'les' : 'la'}`, `if you have ${cost}, spend ${e.n > 1 ? 'them' : 'it'}`), e.then);
        branch(inline ? pick(c, 'si tu n’en as pas assez', 'if you do not have enough') : pick(c, 'sinon', 'otherwise'), e.else ?? []);
        break;
      }
      case 'spendAllParts': branch(pick(c, 'dépense toutes tes **Pièces**', 'spend all your **Parts**'), e.then, { ...c, x: 'parts' }); break;
      case 'repeat': branch(repeatHead(c, e.n), e.do); break;
      case 'power': {
        const lasting = c.permanent || isNextTurnOnly(e.hook) ? heads : [...heads, pick(c, 'jusqu’à la fin du combat', 'for the rest of combat')];
        out.push(...hookSentences(c, e.hook, lasting, true));
        break;
      }
      case 'mod': {
        const parts = modParts(c, e.mods);
        const lasting = c.permanent ? heads : [...heads, pick(c, 'jusqu’à la fin du combat', 'for the rest of combat')];
        if (lasting.length === 0) out.push(...parts.map((p) => sentence(c, [], [p])));
        else if (parts.length > 0) out.push(sentence(c, lasting, [parts.join(pick(c, ' ; ', '; '))]));
        break;
      }
      default: throw new Error(`effet sans texte : ${e.op}`);
    }
  }
  flush();
  return out;
}
function repeatHead(c: Ctx, n: Val): string {
  if (typeof n === 'number') return pick(c, `${n} fois`, n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
  if (n.of === 'x' && c.x === 'energy') {
    const k = `${n.per === 1 ? '' : num(n.per, c.lang)}X${n.base ? `+${n.base}` : ''}`;
    return pick(c, `${k} fois`, `${k} times`) + notes(c, n);
  }
  const { n: step, per } = perPart(c, n);
  if (n.base) return pick(c, `${n.base} fois, +${step} ${per}`, `${n.base} ${n.base === 1 ? 'time' : 'times'}, +${step} ${per}`) + notes(c, n);
  return pick(c, `${step === 1 ? 'une' : step} fois ${per}`, `${step === 1 ? 'once' : `${step} times`} ${per}`) + notes(c, n);
}

// ─── Modificateurs passifs ────────────────────────────────────────────────────────────────────────
type ModText = (n: number, c: Ctx) => string;
const shells = (c: Ctx, fr: string, en: string): string => my(c, [`tes obus ${fr}`, `ses obus ${fr}`], [`your shells ${en}`, `its shells ${en}`]);
const armorN = (n: number): string => `{armor:${Math.abs(n)}}`;
const plusCards = (c: Ctx, n: number): string => `${signed(n, c.lang)} ${CARD[c.lang][many(n, c.lang) ? 1 : 0]}`;

const perBounceText = (c: Ctx, m: { bounceDmg?: number; bouncePen?: number }): string =>
  shells(c, `gagnent ${bounceGains(c, m)} à chaque rebond`, `gain ${bounceGains(c, m)} on each bounce`);

const MOD_TEXT: Record<keyof Mods, ModText> = {
  energy: (n, c) => pick(c, `${signed(n, 'fr')} Énergie par tour`, `${signed(n, 'en')} Energy per turn`),
  draw: (n, c) => pick(c, `${plusCards(c, n)} ${many(n, 'fr') ? 'piochées' : 'piochée'} par tour`, `${plusCards(c, n)} drawn per turn`),
  maxHand: (n, c) => pick(c, `${plusCards(c, n)} en main au maximum`, `${signed(n, 'en')} maximum hand size`),
  pen: (n, c) => shells(c, `ont ${signed(n, 'fr')} mm de PEN`, `have ${signed(n, 'en')} mm PEN`),
  dmg: (n, c) => shells(c, `ont ${signed(n, 'fr')} ${many(n, 'fr') ? 'dégâts' : 'dégât'}`, `have ${signed(n, 'en')} damage`),
  flankPen: (n, c) => shells(c, `ont ${signed(n, 'fr')} mm de PEN sur le **Flanc**`, `have ${signed(n, 'en')} mm PEN against the **Flank**`),
  breachPct: (n, c) => pick(c, `chaque **Brèche** ajoute ${n} % de dégâts de plus`, `each **Breach** adds ${n}% more damage`),
  overpenPct: (n, c) => pick(c, `la **surperforation** ajoute ${n} % de dégâts de plus par palier`, `**overmatch** adds ${n}% more damage per step`),
  pierceBounces: (n, c) => shells(c, n === 1 ? 'peuvent rebondir une fois même après avoir percé' : `peuvent rebondir ${n} fois même après avoir percé`, n === 1 ? 'can bounce once even after piercing' : `can bounce ${n} times even after piercing`),
  mineDmg: (n, c) => pick(c, `tes **Mines** infligent ${signed(n, 'fr')} dégâts`, `your **Mines** deal ${signed(n, 'en')} damage`),
  keepFire: (_, c) => pick(c, 'l’**Incendie** des ennemis ne diminue plus', 'enemy **Fire** no longer drops'),
  bounces: (n, c) => (n < 0
    ? shells(c, `rebondissent ${-n} fois de moins`, `bounce ${-n} fewer ${n === -1 ? 'time' : 'times'}`)
    : shells(c, `peuvent rebondir ${n} fois de plus`, `can bounce ${n} more ${n === 1 ? 'time' : 'times'}`)),
  bounceDmgPct: (n, c) => shells(c, `gardent ${signed(n, 'fr')} % de leurs dégâts en rebondissant`, `keep ${signed(n, 'en')}% of their damage when they bounce`),
  bounceDmg: (n, c) => perBounceText(c, { bounceDmg: n }),
  bouncePen: (n, c) => perBounceText(c, { bouncePen: n }),
  tearOnRicochet: (n, c) => shells(c, `**arrachent** ${armorN(n)} mm de plus en ricochant`, `**strip** ${armorN(n)} mm more when they ricochet`),
  tearOnPierce: (n, c) => shells(c, `**arrachent** ${armorN(n)} mm de **Blindage** en perçant`, `**strip** ${armorN(n)} mm of **Armor** when they pierce`),
  wear: (n, c) => (n <= -SHOT.wear
    ? my(c, ['les obus qui ricochent sur toi n’**usent** plus ton **Blindage**', 'les obus qui ricochent sur lui n’**usent** plus son **Blindage**'],
      ['shells that ricochet off you no longer **wear** your **Armor**', 'shells that ricochet off it no longer **wear** its **Armor**'])
    : my(c, [`chaque obus qui ricoche sur toi **use** ${armorN(n)} mm de plus`, `chaque obus qui ricoche sur lui **use** ${armorN(n)} mm de plus`],
      [`each shell that ricochets off you **wears** ${armorN(n)} mm more`, `each shell that ricochets off it **wears** ${armorN(n)} mm more`])),
  armor: (n, c) => `${n < 0 ? '−' : '+'}${armorN(n)} ${pick(c, 'mm de **Blindage**', 'mm of **Armor**')}`,
  platingKept: (n, c) => my(c,
    [`au début de ton tour, garde jusqu’à {plating:${n}} **Renfort**`, `au début de son tour, garde jusqu’à {plating:${n}} **Renfort**`],
    [`keep up to {plating:${n}} **Plating** at the start of your turn`, `keeps up to {plating:${n}} **Plating** at the start of its turn`]),
  startPlating: (n, c) => my(c,
    [`commence chaque combat avec {plating:${n}} **Renfort**`, `commence le combat avec {plating:${n}} **Renfort**`],
    [`start each combat with {plating:${n}} **Plating**`, `starts the combat with {plating:${n}} **Plating**`]),
  potionSlots: (n, c) => pick(c, `${signed(n, 'fr')} ${many(n, 'fr') ? 'emplacements' : 'emplacement'} de ravitaillement`, `${signed(n, 'en')} supply ${many(n, 'en') ? 'slots' : 'slot'}`),
  shopPct: (n, c) => pick(c, `prix du marchand : ${signed(n, 'fr')} %`, `shop prices: ${signed(n, 'en')}%`),
  rewardCards: (n, c) => pick(c, `${plusCards(c, n)} au choix dans les récompenses`, `${plusCards(c, n)} to choose from in rewards`),
  restHealPct: (n, c) => pick(c, `réparer au repos rend ${signed(n, 'fr')} % des PV max`, `repairing at a rest stop restores ${signed(n, 'en')}% of max HP`),
  scrapPct: (n, c) => pick(c, `${signed(n, 'fr')} % de Ferraille gagnée`, `${signed(n, 'en')}% Scrap earned`),
  combatHeal: (n, c) => (n < 0
    ? pick(c, `perds ${-n} PV après chaque combat gagné`, `lose ${-n} HP after each combat you win`)
    : pick(c, `récupère ${n} PV après chaque combat gagné`, `recover ${n} HP after each combat you win`)),
  upgradedRewardsPct: (n, c) => (n >= 100
    ? pick(c, 'les cartes en récompense sont toujours **peintes**', 'reward cards are always **painted**')
    : pick(c, `les cartes en récompense ont ${signed(n, 'fr')} % de chance d’être **peintes**`, `reward cards have ${signed(n, 'en')}% chance to be **painted**`)),
  noRestHeal: (_, c) => pick(c, 'tu ne peux plus réparer au repos', 'you can no longer repair at rest stops'),
  noScrap: (_, c) => pick(c, 'tu ne gagnes plus de Ferraille', 'you no longer earn Scrap'),
  retainHand: (_, c) => pick(c, 'garde ta main à la fin du tour', 'keep your hand at the end of the turn'),
};
/** Un fragment par modificateur non nul, dans l'ordre du contrat ; dégâts et PEN vont ensemble. */
function modParts(c: Ctx, mods: Mods): string[] {
  const out: string[] = [];
  const paired = new Set<keyof Mods>();
  if (mods.pen && mods.dmg) {
    paired.add('pen').add('dmg');
    const list = listOf([`${signed(mods.pen, c.lang)} mm ${pick(c, 'de PEN', 'PEN')}`, `${signed(mods.dmg, c.lang)} ${DAMAGE[c.lang][many(mods.dmg, c.lang) ? 1 : 0]}`], c.lang);
    out.push(shells(c, `ont ${list}`, `have ${list}`));
  }
  if (mods.bounceDmg && mods.bouncePen) paired.add('bounceDmg').add('bouncePen');
  for (const key of Object.keys(MOD_TEXT) as (keyof Mods)[]) {
    const n = mods[key];
    if (!n) continue;
    if (!paired.has(key)) out.push(MOD_TEXT[key](n, c));
    else if (key === 'bounceDmg') out.push(perBounceText(c, mods));
  }
  return out;
}

// ─── Hors combat ──────────────────────────────────────────────────────────────────────────────────
const RARITY: Record<Exclude<RelicDef['rarity'], 'starter'> | 'starter', L10n> = {
  starter: { fr: 'un artefact de départ', en: 'a starter relic' }, common: { fr: 'un artefact commun', en: 'a common relic' },
  uncommon: { fr: 'un artefact peu commun', en: 'an uncommon relic' }, rare: { fr: 'un artefact rare', en: 'a rare relic' },
  boss: { fr: 'un artefact de boss', en: 'a boss relic' }, shop: { fr: 'un artefact de boutique', en: 'a shop relic' },
  event: { fr: 'un artefact insolite', en: 'an unusual relic' }, gun: { fr: 'un canon', en: 'a gun' },
};
function hpAmount(c: Ctx, e: { n?: number; pct?: number }): string {
  const parts: string[] = [];
  if (e.pct) parts.push(e.pct >= 100 ? pick(c, 'tous tes PV', 'all your HP') : pick(c, `${e.pct} % de tes PV max`, `${e.pct}% of your max HP`));
  if (e.n) parts.push(`${e.n} ${pick(c, 'PV', 'HP')}`);
  return listOf(parts, c.lang);
}
function deckText(c: Ctx, e: Extract<RunEffect, { op: 'deck' }>): string {
  const verb: Record<typeof e.action, L10n> = {
    upgrade: { fr: '**peins**', en: '**paint**' }, remove: { fr: 'retire', en: 'remove' },
    transform: { fr: '**transforme**', en: '**transform**' }, duplicate: { fr: 'copie', en: 'duplicate' },
  };
  return pick(c,
    `${verb[e.action].fr} ${count(c, null, e.n, CARD)}${e.random ? ' au hasard' : ''} de ton deck`,
    `${verb[e.action].en} ${e.n} ${e.random ? 'random ' : ''}${e.n === 1 ? 'card' : 'cards'} ${e.action === 'remove' ? 'from' : 'in'} your deck`);
}
/** `times` : le même effet, plusieurs fois de suite. */
function runClause(c: Ctx, e: Exclude<RunEffect, { op: 'chance' }>, times = 1): string {
  if (times > 1) {
    if (e.op === 'potion' && !e.id) return pick(c, `obtiens ${times} ravitaillements`, `obtain ${times} supplies`);
    if (e.op === 'gainCard') return pick(c, `ajoute ${times} ${quote(c, cardName(e.id), e.upgraded)} à ton deck`, `add ${times} ${quote(c, cardName(e.id), e.upgraded)} to your deck`);
    return `${pick(c, `${times} fois`, times === 2 ? 'twice' : `${times} times`)}, ${runClause(c, e)}`;
  }
  switch (e.op) {
    case 'scrap': return pick(c, `${e.n < 0 ? 'perds' : 'gagne'} ${Math.abs(e.n)} Ferraille`, `${e.n < 0 ? 'lose' : 'gain'} ${Math.abs(e.n)} Scrap`);
    case 'heal': return pick(c, `récupère ${hpAmount(c, e)}`, `recover ${hpAmount(c, e)}`);
    case 'hurt': return pick(c, `perds ${hpAmount(c, e)}`, `lose ${hpAmount(c, e)}`);
    case 'maxHp': return `${signed(e.n, c.lang)} ${pick(c, 'PV max', 'max HP')}`;
    case 'relic': return pick(c, `obtiens ${e.id ? quote(c, relicName(e.id)) : RARITY_OR_ANY(e.rarity).fr}`, `obtain ${e.id ? quote(c, relicName(e.id)) : RARITY_OR_ANY(e.rarity).en}`);
    case 'loseRelic': return pick(c, 'perds un artefact au hasard', 'lose a random relic');
    case 'potion': return pick(c, `obtiens ${e.id ? quote(c, potionName(e.id)) : 'un ravitaillement'}`, `obtain ${e.id ? quote(c, potionName(e.id)) : 'a supply'}`);
    case 'gainCard': return pick(c, `ajoute ${quote(c, cardName(e.id), e.upgraded)} à ton deck`, `add ${quote(c, cardName(e.id), e.upgraded)} to your deck`);
    case 'cardReward': {
      const rarityFr = { starter: ' de départ', common: ' commune', uncommon: ' peu commune', rare: ' rare', special: ' spéciale' } as const;
      const rarityEn = { starter: 'starter ', common: 'common ', uncommon: 'uncommon ', rare: 'rare ', special: 'special ' } as const;
      return pick(c,
        `choisis une carte${e.rarity ? rarityFr[e.rarity] : ''}${e.upgraded ? ' **peinte**' : ''} parmi 3${e.pool ? ` ${poolName(c, e.pool)}` : ''}`,
        `choose 1 of 3 ${e.upgraded ? '**painted** ' : ''}${e.rarity ? rarityEn[e.rarity] : ''}cards${e.pool ? ` ${poolName(c, e.pool)}` : ''}`);
    }
    case 'deck': return deckText(c, e);
  }
}
const RARITY_OR_ANY = (r: RelicDef['rarity'] | undefined): L10n => (r ? RARITY[r] : { fr: 'un artefact', en: 'a relic' });
function runSentences(c: Ctx, effects: readonly RunEffect[], heads: readonly string[] = []): string[] {
  const out: string[] = [];
  let run: string[] = [];
  const flush = (): void => {
    if (heads.length > 0 && run.length > 0) out.push(sentence(c, heads, run));
    else for (const r of run) out.push(sentence(c, [], [r]));
    run = [];
  };
  for (let i = 0; i < effects.length; i++) {
    const e = effects[i]!;
    if (e.op !== 'chance') {
      let times = 1;
      while (JSON.stringify(effects[i + 1]) === JSON.stringify(e)) { times++; i++; }
      run.push(runClause(c, e, times));
      continue;
    }
    flush();
    const none = pick(c, 'rien ne se passe', 'nothing happens');
    const branch = (head: string, body: readonly RunEffect[]): void => {
      if (body.length > 0) out.push(...runSentences(c, body, [...heads, head]));
      else out.push(sentence(c, [...heads, head], [none]));
    };
    branch(pick(c, `${e.pct} % de chance`, `${e.pct}% chance`), e.then);
    if (e.else?.length || e.elseText || e.then.length === 0) branch(pick(c, 'sinon', 'otherwise'), e.else ?? []);
  }
  flush();
  return out;
}

// ─── API publique ─────────────────────────────────────────────────────────────────────────────────
const finish = (sentences: readonly string[], lang: Lang): string => typo(sentences.join(' '), lang);
const targetOf = (t: CardTarget): TargetIs => (t === 'ally' ? 'ally' : 'enemy');

/** Types d'obus tirés par une carte, dans l'ordre, sans doublon. */
export function ammoIn(body: Pick<CardBody, 'effects' | 'inHand'>): Ammo[] {
  const found = new Set<Ammo>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) { x.forEach(walk); return; }
    if (typeof x !== 'object' || x === null) return;
    const o = x as { op?: string; ammo?: Ammo };
    if (o.op === 'shot') found.add(o.ammo ?? 'ap');
    Object.values(x).forEach(walk);
  };
  walk(body.effects); walk(body.inHand);
  return [...found];
}

/** Texte d'un corps de carte. `type` : un Système est permanent par nature. */
export function describeBody(body: CardBody, type: CardType, lang: Lang, live?: DescribeCtx): string {
  const c = newCtx(lang, { target: targetOf(body.target), implicit: body.target === 'enemy', permanent: type === 'system', isShot: type === 'shot', live });
  const out: string[] = [];
  const flags: L10n[] = [];
  if (body.cost === 'unplayable') flags.push({ fr: '**Injouable**', en: '**Unplayable**' });
  if (body.innate) flags.push({ fr: '**Innée**', en: '**Innate**' });
  if (body.retain) flags.push({ fr: '**Conservée**', en: '**Retain**' });
  if (body.ethereal) flags.push({ fr: '**Volatile**', en: '**Ethereal**' });
  for (const a of ammoIn(body)) flags.push({ fr: `**${AMMO_TEXTS[a].name.fr}**`, en: `**${AMMO_TEXTS[a].name.en}**` });
  out.push(...flags.map((f) => `${f[lang]}.`));
  out.push(...effectSentences(c, body.effects));
  for (const hook of body.inHand ?? []) out.push(...hookSentences({ ...c, target: 'enemy', implicit: false }, hook, [pick(c, 'en main', 'while in hand')]));
  if (body.exhaust) out.push(pick(c, '**Épuise**.', '**Exhaust**.'));
  return finish(out, lang);
}
/** Texte complet d'une carte, peinte ou non. `live` : valeurs courantes, pour afficher les nombres réels en combat. */
export function describeCard(card: Pick<CardInst, 'id' | 'up'>, lang: Lang, live?: DescribeCtx): string {
  const def = CARDS[card.id];
  if (!def) return '';
  return describeBody(cardBody(card), def.type, lang, live);
}

export function describeMods(mods: Mods, lang: Lang, pov: 'you' | 'foe' = 'you'): string {
  const c = newCtx(lang, { pov });
  return finish(modParts(c, mods).map((p) => sentence(c, [], [p])), lang);
}
export function describeHooks(hooks: readonly Hook[], lang: Lang, pov: 'you' | 'foe' = 'you', live?: DescribeCtx): string {
  const c = newCtx(lang, { pov, implicit: false, live });
  return finish(hooks.flatMap((h) => hookSentences(c, h)), lang);
}
export function describeRelic(relic: string | RelicDef, lang: Lang): string {
  const def = typeof relic === 'string' ? relicDef(relic) : relic;
  if (def.text) return typo(def.text[lang], lang);
  const c = newCtx(lang, { implicit: false });
  const pickup = runSentences(c, def.onPickup ?? [], def.onPickup?.length ? [pick(c, 'en l’obtenant', 'when obtained')] : []);
  return [describeMods(def.mods ?? {}, lang), describeHooks(def.hooks ?? [], lang), finish(pickup, lang)].filter(Boolean).join(' ');
}
export function describePotion(potion: string | PotionDef, lang: Lang): string {
  const def = typeof potion === 'string' ? potionDef(potion) : potion;
  const c = newCtx(lang, { target: targetOf(def.target), implicit: def.target === 'enemy' });
  const inCombat = effectSentences(c, def.effects);
  if (!def.anytime?.length) return finish(inCombat, lang);
  const outside = runSentences(c, def.anytime);
  if (inCombat.join(' ') === outside.join(' ')) return finish([...inCombat, pick(c, 'Utilisable aussi hors combat.', 'Can also be used outside combat.')], lang);
  return finish([...inCombat, ...runSentences(c, def.anytime, inCombat.length > 0 ? [pick(c, 'hors combat', 'outside combat')] : [])], lang);
}
/** Conséquences d'un choix d'événement, affichées sous son libellé. */
export function describeEventOption(option: Pick<EventDef['options'][number], 'effects'>, lang: Lang): string {
  return finish(runSentences(newCtx(lang), option.effects), lang);
}
export function describeRunEffects(effects: readonly RunEffect[], lang: Lang): string {
  return finish(runSentences(newCtx(lang), effects), lang);
}
/** Pourquoi un choix d'événement est grisé. */
export function describeRunCond(cond: RunCond, lang: Lang): string {
  const c = newCtx(lang);
  switch (cond.k) {
    case 'scrap': return pick(c, `Il faut ${cond.gte} Ferraille.`, `Requires ${cond.gte} Scrap.`);
    case 'hp': return pick(c, `Il faut plus de ${cond.gt} PV.`, `Requires more than ${cond.gt} HP.`);
    case 'hasRelics': return pick(c,
      `Il faut au moins ${cond.gte} ${many(cond.gte, 'fr') ? 'artefacts' : 'artefact'} en plus de celui de départ.`,
      `Requires at least ${cond.gte} ${many(cond.gte, 'en') ? 'relics' : 'relic'} besides your starter.`);
    case 'hasPotion': return pick(c, 'Il faut un ravitaillement.', 'Requires a supply.');
    case 'upgradable': return pick(c, 'Il faut une carte à **peindre**.', 'Requires a card to **paint**.');
    case 'tank': { const name = TANKS[cond.is]?.name[lang] ?? cond.is; return pick(c, `Réservé au ${name}.`, `${name} only.`); }
  }
}
/** Texte d'une action ennemie, à la troisième personne : « Inflige 14 dégâts, PEN 10. » */
export function describeMove(move: Pick<MoveDef, 'effects'>, lang: Lang, live?: DescribeCtx): string {
  return finish(effectSentences(newCtx(lang, { pov: 'foe', live }), move.effects), lang);
}
/** Particularités permanentes d'un ennemi : modificateurs, réactions, altérations de départ. `live` : voir `traitNumbers`. */
export function describeEnemyTraits(enemy: string | EnemyDef, lang: Lang, live?: DescribeCtx): string {
  const def = typeof enemy === 'string' ? ENEMIES[enemy] : enemy;
  if (!def) return '';
  const c = newCtx(lang, { pov: 'foe' });
  const start: string[] = [];
  if (def.startPlating) start.push(count(c, 'plating', def.startPlating, PLATING));
  for (const [id, n] of Object.entries(def.startStatuses ?? {}) as [StatusId, number][]) start.push(`${n} **${STATUSES[id].name[lang]}**`);
  const opening = start.length > 0 ? sentence(c, [], [`${pick(c, 'commence avec', 'starts with')} ${listOf(start, lang)}`]) : '';
  return [typo(opening, lang), describeMods(def.mods ?? {}, lang, 'foe'), describeHooks(def.hooks ?? [], lang, 'foe', live)].filter(Boolean).join(' ');
}

// ─── Mots-clés ────────────────────────────────────────────────────────────────────────────────────
export interface Keyword { name: L10n; text: L10n }
/** Formes reconnues entre `**`, en minuscules, en plus du nom. */
const FORMS: Record<string, Record<Lang, readonly string[]>> = {
  arracher: { fr: ['arrache', 'arraches', 'arrachent', 'arraché', 'arrachés', 'arracher'], en: ['strip', 'strips', 'stripped'] },
  usure: { fr: ['use', 'usent'], en: ['wear', 'wears'] },
  perforation: { fr: ['perforations'], en: ['pierces'] },
  ricochet: { fr: ['ricochets'], en: ['ricochets'] },
  traversee: { fr: ['traverse', 'traversent'], en: ['overpenetrates', 'overpenetrate'] },
  direct: { fr: ['direct', 'directs'], en: ['direct'] },
  croise: { fr: ['tirs croisés'], en: ['crossfires'] },
  epuise: { fr: ['épuises', 'épuisée', 'épuisées', 'épuisés'], en: ['exhausts', 'exhausted'] },
  peinture: { fr: ['peins', 'peinte', 'peintes', 'peindre'], en: ['paint', 'painted'] },
  pieces: { fr: ['pièce'], en: ['part'] },
  tourelle: { fr: ['tourelles'], en: ['turrets'] },
  ...Object.fromEntries((Object.keys(TURRET_TEXTS) as TurretKind[]).map((k) => [`t-${k}`, { fr: [TURRET_TEXTS[k].name.fr.replace('Tourelle', 'Tourelles').toLowerCase()], en: [`${TURRET_TEXTS[k].name.en}s`.toLowerCase()] }])),
  breche: { fr: ['brèches'], en: ['breaches'] },
  mine: { fr: ['mines'], en: ['mines'] },
  allie: { fr: ['alliés'], en: ['allies'] },
  transformer: { fr: ['transforme'], en: [] },
};
const kw = (frName: string, enName: string, fr: string, en: string): Keyword => ({ name: { fr: frName, en: enName }, text: { fr: typo(fr, 'fr'), en } });

/** Définitions pour les infobulles, par id. Les altérations y figurent sous leur StatusId. */
export const KEYWORDS: Record<string, Keyword> = {
  renfort: kw('Renfort', 'Plating', 'Absorbe les dégâts avant les PV. Disparaît au début de ton tour.', 'Absorbs damage before HP. Lost at the start of your turn.'),
  blindage: kw('Blindage', 'Armor',
    'Épaisseur en mm. Un obus dont la PEN l’atteint perce toujours ; sinon, chaque mm manquant lui retire 2 % de chance. −20 mm à chaque obus qui ricoche, jusqu’à la fin du combat.',
    'Thickness in mm. A shell whose PEN reaches it always pierces; otherwise each missing mm takes away 2% chance. −20 mm for each shell that ricochets, until the end of combat.'),
  pen: kw('PEN', 'PEN',
    'Pénétration en mm. Si elle atteint le Blindage, l’obus perce toujours. Sinon : 100 %, −2 % par mm manquant.',
    'Penetration in mm. If it reaches the Armor, the shell always pierces. Otherwise: 100%, −2% per missing mm.'),
  avant: kw('Avant', 'Front', 'Facette frappée par défaut. Elle oppose tout le Blindage.', 'The side hit by default. It uses the full Armor value.'),
  flanc: kw('Flanc', 'Flank', 'Facette fragile : elle n’oppose que la moitié du Blindage, arrondie en dessous.', 'The weak side: it only uses half the Armor, rounded down.'),
  perforation: kw('Perforation', 'Pierce', 'L’obus perce et inflige ses dégâts. Compte aussi après un rebond.', 'The shell gets through and deals its damage. Also counts after a bounce.'),
  ricochet: kw('Ricochet', 'Ricochet',
    'Un obus qui ne perce pas n’inflige rien, use 20 mm de Blindage et rebondit une fois vers le voisin annoncé, sur le Flanc, avec la moitié de ses dégâts.',
    'A shell that fails to pierce deals nothing, wears 20 mm of Armor and bounces once to the marked neighbor, on the Flank, with half its damage.'),
  usure: kw('Usure', 'Wear', 'Un obus qui ricoche fait perdre 20 mm de Blindage jusqu’à la fin du combat.', 'A shell that ricochets costs 20 mm of Armor until the end of combat.'),
  arracher: kw('Arracher', 'Strip',
    'Retire du Blindage jusqu’à la fin du combat, sans descendre sous 0. L’usure compte : ton obus qui ricoche sur un ennemi lui arrache 20 mm.',
    'Removes Armor until the end of combat, never below 0. Wear counts: your shell that ricochets off an enemy strips 20 mm from it.'),
  traversee: kw('Traversée', 'Overpenetration',
    'L’obus qui perce continue et frappe l’Avant de l’ennemi suivant, à droite, à pleins dégâts, avec son propre jet.',
    'A shell that pierces carries on and hits the Front of the next enemy to the right, at full damage, with its own roll.'),
  direct: kw('Dégâts directs', 'Direct damage', 'Sans jet : ils ne percent ni ne ricochent. Le Renfort les absorbe.', 'No roll: they neither pierce nor ricochet. Plating absorbs them.'),
  croise: kw('Tir croisé', 'Crossfire',
    'Ton premier obus du tour sur un ennemi déjà touché ce tour par un allié frappe le Flanc.',
    'Your first shell of the turn on an enemy already hit this turn by an ally strikes the Flank.'),
  surperforation: kw('Surperforation', 'Overmatch',
    'Obus perforant : +25 % de dégâts par tranche de 50 mm de PEN au-dessus du Blindage.', 'Armor-piercing shell: +25% damage for every 50 mm of PEN above the Armor.'),
  tourelle: kw('Tourelle', 'Turret',
    `Elle tire seule à la fin de ton tour, puis gagne en puissance. ${TURRET.slots} places : au-delà, la nouvelle renforce la plus faible du même genre.`,
    `Fires on its own at the end of your turn, then grows stronger. ${TURRET.slots} slots: beyond that, a new one upgrades the weakest of its kind.`),
  ...Object.fromEntries((Object.keys(TURRET_TEXTS) as TurretKind[]).map((k) => { const T = TURRET_TEXTS[k], d = T.does(TURRET[k].level); return [`t-${k}`, kw(T.name.fr, T.name.en, `À la fin de ton tour, ${d.fr}. ${T.grows.fr}.`, `At the end of your turn, ${d.en}. ${T.grows.en}.`)]; })),
  ...Object.fromEntries((Object.keys(AMMO_TEXTS) as Ammo[]).map((k) => [`a-${k}`, kw(AMMO_TEXTS[k].name.fr, AMMO_TEXTS[k].name.en, AMMO_TEXTS[k].text.fr, AMMO_TEXTS[k].text.en)])),
  epuise: kw('Épuise', 'Exhaust', 'La carte est retirée jusqu’à la fin du combat.', 'The card is removed until the end of combat.'),
  volatile: kw('Volatile', 'Ethereal', 'S’épuise si elle est encore en main à la fin du tour.', 'Exhausts if it is still in hand at the end of the turn.'),
  conservee: kw('Conservée', 'Retain', 'N’est pas défaussée à la fin du tour.', 'Not discarded at the end of the turn.'),
  innee: kw('Innée', 'Innate', 'Toujours dans la main de départ.', 'Always in your opening hand.'),
  injouable: kw('Injouable', 'Unplayable', 'Ne peut pas être jouée.', 'Cannot be played.'),
  peinture: kw('Peinte', 'Painted', 'Version améliorée de la carte.', 'The improved version of the card.'),
  transformer: kw('Transformer', 'Transform',
    'La carte est remplacée par une autre du même paquet, tirée au hasard et non peinte.',
    'The card is replaced by another one from the same set, picked at random and unpainted.'),
  pieces: kw('Pièces', 'Parts',
    'Ressource du Démonteur : 1 par tranche de 20 mm de Blindage arrachés à un ennemi, par lui ou un allié, ricochets compris. Gardées pendant tout le combat.',
    'The Wrecker’s resource: 1 for every 20 mm of Armor stripped from an enemy, by it or an ally, ricochets included. Kept for the whole combat.'),
  energie: kw('Énergie', 'Energy', 'Sert à jouer tes cartes. Elle revient au complet à chaque tour ; ce qui reste est perdu.', 'Used to play your cards. It refills every turn; whatever is left is lost.'),
  pioche: kw('Piocher', 'Draw', 'Prends la carte du dessus de ta pioche. Si elle est vide, ta défausse est mélangée pour la refaire.', 'Take the top card of your draw pile. If it is empty, your discard pile is shuffled to refill it.'),
  defausse: kw('Défausser', 'Discard', 'La carte part dans ta défausse. Elle reviendra une fois la pioche vide.', 'The card goes to your discard pile. It comes back once the draw pile is empty.'),
  allie: kw('Allié', 'Ally', 'Un autre joueur en vie. En solo, une carte qui vise un allié s’applique à ton propre tank.', 'Another player still alive. In solo, a card that targets an ally applies to your own tank.'),
  affut: kw('Affût', 'Ambush', 'À la fin de ton tour, chaque Énergie non dépensée te donne 40 mm de Visée.', 'At the end of your turn, each unspent Energy grants you 40 mm of Aim.'),
  carambolage: kw('Carambolage', 'Carom',
    'Tes obus gardent tous leurs dégâts en rebondissant, gagnent +4 dégâts et +20 mm de PEN à chaque rebond et rebondissent jusqu’à 3 fois. Sans voisin, ils reviennent sur le Flanc de la même cible.',
    'Your shells keep all their damage when they bounce, gain +4 damage and +20 mm PEN on each bounce and bounce up to 3 times. With no neighbor, they come back to the Flank of the same target.'),
  renvoi: kw('Renvoi', 'Return Fire',
    'Un obus ennemi qui ricoche sur toi repart vers son tireur, sur le Flanc, avec la moitié de ses dégâts et un nouveau jet.',
    'An enemy shell that ricochets off you flies back at its shooter, on the Flank, with half its damage and a new roll.'),
  postures: kw('Postures', 'Stances', 'Tu peux changer de posture une fois par tour, gratuitement.', 'You can switch stance once per turn, for free.'),
  recuperation: kw('Récupération', 'Salvage',
    'Chaque tranche de 20 mm de Blindage arrachée à un ennemi, par toi ou un allié, te donne 1 Pièce, ricochets compris.',
    'Every 20 mm of Armor stripped from an enemy, by you or an ally, gives you 1 Part, ricochets included.'),
  surregime: kw('Surrégime', 'Overdrive',
    `Un combat ne dure pas éternellement : à partir du tour ${OVERDRIVE.fromTurn}, tous les ennemis gagnent ${OVERDRIVE.puissance} Puissance et ${OVERDRIVE.calibrage} mm de Calibrage au début de chaque tour, puis de plus en plus.`,
    `No fight lasts forever: from turn ${OVERDRIVE.fromTurn} on, all enemies gain ${OVERDRIVE.puissance} Power and ${OVERDRIVE.calibrage} mm of Calibration at the start of each turn, then more and more.`),
  'posture-face': kw('Posture de face', 'Head-on Stance', '+40 mm de Blindage à l’Avant, mais Flanc à 0.', '+40 mm of Armor on the Front, but the Flank drops to 0.'),
  'posture-mobile': kw('Posture mobile', 'Mobile Stance', '+1 carte piochée au début du tour.', '+1 card drawn at the start of the turn.'),
  ...Object.fromEntries(Object.values(STATUSES).map((s) => [s.id, { name: s.name, text: { fr: typo(s.rule.fr, 'fr'), en: s.rule.en } }])),
};

const LABELS: Record<Lang, Map<string, string>> = { fr: new Map(), en: new Map() };
for (const lang of ['fr', 'en'] as const) {
  for (const [id, k] of Object.entries(KEYWORDS)) {
    LABELS[lang].set(k.name[lang].toLowerCase(), id);
    for (const form of FORMS[id]?.[lang] ?? []) LABELS[lang].set(form, id);
  }
}
/** Id de KEYWORDS pour un mot trouvé entre `**`, ou null. */
export const keywordOf = (label: string, lang: Lang): string | null => LABELS[lang].get(label.toLowerCase()) ?? null;
/** Mots-clés cités dans un texte, sans doublon et dans l'ordre : la liste d'infobulles d'une carte. */
export function keywordsIn(text: string, lang: Lang): string[] {
  const ids = new Set<string>();
  for (const m of text.matchAll(/\*\*([^*]+)\*\*/g)) { const id = keywordOf(m[1] ?? '', lang); if (id) ids.add(id); }
  return [...ids];
}
/** Effets dits en toutes lettres, sans mot-clé en gras : « PEN 5 », « à chaque rebond », « pioche 1 carte ». */
const SPOKEN: [id: string, Record<Lang, RegExp>][] = [
  ['pen', { fr: /\bPEN\b/, en: /\bPEN\b/ }],
  ['perforation', { fr: /perc[eé]/i, en: /(?<!Armor-)pierc/i }],
  ['ricochet', { fr: /\bPEN\b|rebond|ricoch/i, en: /\bPEN\b|bounc|ricochet/i }],
  ['traversee', { fr: /travers/i, en: /overpenetrat/i }],
  ['energie', { fr: /énergie|coûte/i, en: /energy|costs?\b/i }],
  ['pioche', { fr: /pioche/i, en: /\bdraws?\b|drawn/i }],
  ['defausse', { fr: /défausse/i, en: /discard/i }],
];
/** Tout ce qu'une carte demande d'expliquer, dans l'ordre où elle le dit. */
export function termsIn(text: string, lang: Lang): string[] {
  const plain = plainText(text), at = new Map<string, number>();
  for (const id of keywordsIn(text, lang)) at.set(id, at.size / 1000 + Math.max(0, plain.toLowerCase().indexOf(plainText(KEYWORDS[id]!.name[lang]).toLowerCase())));
  for (const [id, re] of SPOKEN) { const i = plain.search(re[lang]); if (i >= 0 && !at.has(id)) at.set(id, i); }
  return [...at].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}
