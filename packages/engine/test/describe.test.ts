/**
 * Textes de règles. Trois niveaux : phrases de référence, balayage exhaustif du contrat (chaque op, déclencheur, condition,
 * compteur, modificateur, du point de vue du joueur et de l'ennemi), puis tout le contenu du jeu.
 * Les tables indexées par type (`Record<Op, …>`) ne compilent plus si le contrat gagne un cas : le balayage reste complet.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  describeBody, describeCard, describeEnemyTraits, describeEventOption, describeHooks, describeMods, describeMove, describePotion,
  describeRelic, describeRunCond, describeRunEffects, describeStatus, CARD_TYPE_TEXTS, KEYWORDS, keywordOf, keywordsIn, plainText, termsIn,
} from '../src/describe.ts';
import { cardNumbers } from '../src/preview.ts';
import { CARDS, ENEMIES, EVENTS, POTIONS, registerForTest, RELICS, TANKS } from '../src/registry.ts';
import { STATUS_IDS, STATUSES } from '../src/statuses.ts';
import type {
  CardBody, CardDef, CardType, Cond, Counter, Effect, Hook, IntentKind, Lang, Mods, RunCond, RunEffect, ShotMods, StatusId, To, Trigger, Val,
} from '../src/types.ts';

const LANGS: Lang[] = ['fr', 'en'];
const TAGS = new Set(['dmg', 'pen', 'plating', 'armor', 'energy', 'part']);
const NBSP = '\u00A0';

// ─── Relecture automatique ────────────────────────────────────────────────────────────────────────
/** Mots français comptés au pluriel à partir de 2, et leur singulier. */
const COUNTED_FR: [string, string][] = [
  ['carte', 'cartes'], ['dégât', 'dégâts'], ['Pièce', 'Pièces'], ['Tir', 'Tirs'], ['Manœuvre', 'Manœuvres'], ['Système', 'Systèmes'], ['Panne', 'Pannes'],
  ['point', 'points'], ['ennemi', 'ennemis'], ['allié', 'alliés'], ['artefact', 'artefacts'], ['ravitaillement', 'ravitaillements'], ['tour', 'tours'], ['emplacement', 'emplacements'],
];
const COUNTED_EN: [string, string][] = [
  ['card', 'cards'], ['Part', 'Parts'], ['Shot', 'Shots'], ['Maneuver', 'Maneuvers'], ['System', 'Systems'], ['Fault', 'Faults'], ['shell', 'shells'],
  ['point', 'points'], ['enemy', 'enemies'], ['ally', 'allies'], ['relic', 'relics'], ['supply', 'supplies'], ['turn', 'turns'], ['slot', 'slots'], ['time', 'times'],
];

/** Défauts d'un texte de règles, en clair. Vide = texte propre. */
function faults(text: string, lang: Lang): string[] {
  const out: string[] = [];
  const plain = plainText(text);
  const flag = (re: RegExp, what: string, on = plain): void => { const m = re.exec(on); if (m) out.push(`${what} : « ${m[0]} »`); };
  if (text === '') return ['texte vide'];
  flag(/undefined|null|NaN|Infinity|\[object|function/, 'valeur technique');
  // eslint-disable-next-line no-control-regex
  flag(/[\u0000-\u001F]/, 'caractère de contrôle');
  flag(/[ \u00A0]{2,}/, 'double espace');
  flag(/^[ \u00A0]|[ \u00A0]$/, 'espace au bord');
  flag(/[ \u00A0][.,)]|\([ \u00A0]|\.\.|,,|:[ \u00A0]*[.,:]/, 'ponctuation');
  flag(/(?:^|[.] )[a-zà-ÿ]/, 'phrase sans majuscule');
  if (!/[.]$/.test(plain)) out.push('pas de point final');
  flag(/[*{}]/, 'balise mal fermée');
  for (const m of text.matchAll(/\{(\w+):([^}]*)\}/g)) {
    if (!TAGS.has(m[1] ?? '')) out.push(`balise inconnue : ${m[0]}`);
    if (!/^−?\d+([.,]\d+)?$/.test(m[2] ?? '')) out.push(`nombre illisible : ${m[0]}`);
  }
  for (const m of text.matchAll(/\*\*([^*]+)\*\*/g)) if (keywordOf(m[1] ?? '', lang) === null) out.push(`mot-clé sans définition : ${m[1]}`);
  flag(/\p{L}'\p{L}/u, 'apostrophe droite');
  // Répétition d'un mot, sauf les noms propres (« Coucou ! Coucou ! »).
  flag(/(?:^|[ \u00A0])(\p{Ll}+)[ \u00A0]\1(?=[ \u00A0.,:])/u, 'mot répété');
  const counted = lang === 'fr' ? COUNTED_FR : COUNTED_EN;
  for (const m of plain.matchAll(/(?<![\d,.−+X])(\d+)[ \u00A0](\p{L}+)/gu)) {
    const n = Number(m[1]);
    const plural = lang === 'fr' ? n >= 2 : n !== 1;
    for (const [one, several] of counted) if (m[2] === (plural ? one : several)) out.push(`accord : « ${m[0]} »`);
  }
  if (lang === 'fr') {
    flag(/(?<!\u00A0)[:;!?%»]/, 'espace insécable manquante');
    flag(/«(?!\u00A0)/, 'espace insécable manquante');
    flag(/(?<![\p{L}-])(?:de|le|la|que|ne|se|je|te|me)[ ][aeiouyéèêàâîôû]/iu, 'élision');
    flag(/\bsi ils?\b/i, 'élision');
    flag(/(?<!\p{L})(?:à|de) les? /u, 'contraction');
    flag(/\b(?:un|cet|tous les) (?:carte|cartes|Pièces?|Pannes?|Manœuvres?|perforations?)\b/, 'genre');
    flag(/\b(?:une|toutes les \d+) (?:Tirs?|Systèmes?|ricochets?|ennemis?|alliés?|artefacts?)\b/, 'genre');
    flag(/’ /, 'apostrophe suivie d’une espace');
  } else {
    flag(/\u00A0/, 'espace insécable en anglais');
    flag(/[ ][:;!?%]/, 'espace avant ponctuation');
    flag(/\ba [aeiou]/i, 'article a/an');
    flag(/\ban [^aeiou“]/i, 'article a/an');
    flag(/[éèêàçœ]|\b(?:de|la|les|des|une|et|ou|par)\b/, 'français dans l’anglais');
  }
  return out;
}
/** Vérifie un lot de textes d'un coup, pour voir toutes les fautes ensemble. */
function proofread(texts: Iterable<[label: string, text: string, lang: Lang]>): void {
  const bad: string[] = [];
  for (const [label, text, lang] of texts) for (const f of faults(text, lang)) bad.push(`${label} [${lang}] ${f}\n    ${plainText(text)}`);
  expect(bad.join('\n')).toBe('');
}

// ─── Échantillons du contrat ──────────────────────────────────────────────────────────────────────
const TOS: To[] = ['target', 'self', 'foes', 'randomFoe', 'allies', 'team'];
const PLATING: Effect = { op: 'plating', n: 3, to: 'self' };
const DRAW: Effect = { op: 'draw', n: 1 };

const TRIGGERS: Record<Trigger, true> = {
  combatStart: true, turnStart: true, turnEnd: true, combatWon: true, cardPlayed: true, pierce: true, ricochet: true, pierced: true, deflect: true, kill: true,
  tear: true, hpLost: true, platingGained: true, exhausted: true, shuffled: true, potionUsed: true, crossfire: true, allyDown: true, mine: true,
};
const COUNTERS: Record<Exclude<Counter, `self:${StatusId}` | `target:${StatusId}`>, true> = {
  hand: true, draw: true, discard: true, exhaust: true, cardsThisTurn: true, shotsThisTurn: true, piercesThisTurn: true, ricochetsThisTurn: true,
  piercesThisCombat: true, ricochetsThisCombat: true, tornThisTurn: true, tornThisCombat: true, armor: true, plating: true, parts: true, energy: true, hp: true,
  missingHp: true, turn: true, enemies: true, allies: true, relics: true, x: true, targetArmor: true, targetPlating: true, targetMissingHp: true,
  turrets: true, minesThisCombat: true,
};
const ALL_COUNTERS: Counter[] = [
  ...(Object.keys(COUNTERS) as Counter[]), ...STATUS_IDS.flatMap((id): Counter[] => [`self:${id}`, `target:${id}`]),
];
const INTENTS: Record<IntentKind, true> = {
  attack: true, defend: true, buff: true, debuff: true, attackDebuff: true, attackDefend: true, summon: true, escape: true, stunned: true, unknown: true,
};
const TYPES: Record<CardType, true> = { shot: true, maneuver: true, system: true, malus: true };
const keys = <K extends string>(o: Record<K, unknown>): K[] => Object.keys(o) as K[];

const valsOf = (of: Counter): Val[] => [
  { per: 1, of }, { per: 2, of }, { base: 5, per: 1, of }, { base: 5, per: 3, of, max: 20 }, { per: 0.5, of }, { base: 2, per: 0.25, of, max: 9 }, { base: 9, per: -1, of },
];
const condsOf = (of: Counter): Cond[] => [
  { k: 'counter', of, gte: 1 }, { k: 'counter', of, gte: 3 }, { k: 'counter', of, lte: 0 }, { k: 'counter', of, lte: 1 }, { k: 'counter', of, lte: 4 },
  { k: 'counter', of, gte: 2, lte: 2 }, { k: 'counter', of, gte: 2, lte: 5 },
];
const CONDS: Record<Cond['k'], Cond[]> = {
  counter: ALL_COUNTERS.flatMap(condsOf),
  cardType: keys(TYPES).map((is) => ({ k: 'cardType', is })),
  cardCost: [{ k: 'cardCost', lte: 0 }, { k: 'cardCost', gte: 2 }, { k: 'cardCost', lte: 1 }, { k: 'cardCost', gte: 1, lte: 1 }, { k: 'cardCost', gte: 1, lte: 2 }],
  stance: [{ k: 'stance', is: 'face' }, { k: 'stance', is: 'mobile' }],
  lastShot: [{ k: 'lastShot', is: 'pierce' }, { k: 'lastShot', is: 'ricochet' }],
  targetIntent: keys(INTENTS).map((is) => ({ k: 'targetIntent', is })),
  targetTouchedByAlly: [{ k: 'targetTouchedByAlly' }],
  solo: [{ k: 'solo' }],
  not: [{ k: 'not', c: { k: 'not', c: { k: 'solo' } } }],
  all: [{ k: 'all', cs: [{ k: 'cardType', is: 'shot' }, { k: 'cardCost', gte: 2 }, { k: 'counter', of: 'hand', lte: 0 }] }],
  any: [
    { k: 'any', cs: [{ k: 'cardType', is: 'shot' }, { k: 'cardType', is: 'malus' }] },
    { k: 'any', cs: [{ k: 'targetIntent', is: 'attack' }, { k: 'targetIntent', is: 'attackDebuff' }, { k: 'targetIntent', is: 'attackDefend' }] },
  ],
};
const ALL_CONDS: Cond[] = keys(CONDS).flatMap((k) => CONDS[k]).flatMap((c): Cond[] => [c, { k: 'not', c }]);

const SHOT_MODS: Record<keyof ShotMods, ShotMods[]> = {
  bounces: [{ bounces: 1 }, { bounces: 2 }], bounceDmgPct: [{ bounceDmgPct: 100 }], bounceDmg: [{ bounceDmg: 1 }, { bounceDmg: 4 }], bouncePen: [{ bouncePen: 2 }, { bounceDmg: 3, bouncePen: 2 }],
  tearOnRicochet: [{ tearOnRicochet: 1 }, { tearOnRicochet: 2 }], tearOnPierce: [{ tearOnPierce: 1 }], ignorePlating: [{ ignorePlating: true }], flank: [{ flank: true }],
  through: [{ through: true }], force: [{ force: 'pierce' }, { force: 'ricochet' }],
};
const shot = (over: Partial<Extract<Effect, { op: 'shot' }>> = {}): Effect => ({ op: 'shot', dmg: 9, pen: 7, ...over });
const ON: Partial<Extract<Effect, { op: 'shot' }>> = {
  onPierce: [{ op: 'status', id: 'fissure', n: 1, to: 'target' }], onRicochet: [DRAW, { op: 'if', c: { k: 'counter', of: 'hand', lte: 0 }, then: [PLATING], else: [DRAW] }], onKill: [{ op: 'energy', n: 1 }],
};
/** Tous les effets, avec leurs variantes de destinataire et de valeur. */
const EFFECTS: Record<Effect['op'], Effect[]> = {
  shot: [
    shot(), shot(ON), shot({ hits: 3, ...ON }), shot({ hits: 1, dmg: 1 }),
    ...(['target', 'foes', 'randomFoe'] as const).flatMap((to) => [shot({ to }), shot({ to, hits: 3 }), shot({ to, hits: { base: 1, per: 1, of: 'ricochetsThisTurn' } }), shot({ to, hits: { per: 1, of: 'shotsThisTurn', max: 6 } })]),
    ...[{ per: 1, of: 'x' }, { base: 1, per: 1, of: 'x' }, { per: 2, of: 'x' }, { base: 2, per: 3, of: 'x', max: 9 }].map((hits) => shot({ hits: hits as Val })),
    ...keys(SHOT_MODS).flatMap((k) => SHOT_MODS[k]).flatMap((mods) => [shot({ mods }), shot({ mods, hits: 2 })]),
    ...ALL_COUNTERS.flatMap(valsOf).flatMap((v) => [shot({ dmg: v }), shot({ pen: v }), shot({ dmg: v, pen: v, hits: 2 })]),
  ],
  damage: TOS.flatMap((to): Effect[] => [{ op: 'damage', n: 4, to }, { op: 'damage', n: 1, to, pure: true }, { op: 'damage', n: { base: 2, per: 1, of: 'hand' }, to }]),
  plating: [...TOS.flatMap((to): Effect[] => [{ op: 'plating', n: 5, to }, { op: 'plating', n: { per: 2, of: 'hand' }, to }]), { op: 'plating', n: -3, to: 'self' }],
  armor: TOS.flatMap((to) => (['turn', 'combat'] as const).flatMap((dur): Effect[] => [{ op: 'armor', n: 2, to, dur }, { op: 'armor', n: -2, to, dur }])),
  tear: TOS.flatMap((to): Effect[] => [{ op: 'tear', n: 2, to }, { op: 'tear', n: { base: 1, per: 1, of: 'parts' }, to }]),
  status: STATUS_IDS.flatMap((id) => TOS.flatMap((to): Effect[] => [
    { op: 'status', id, n: 2, to }, { op: 'status', id, n: -1, to }, { op: 'status', id, n: { base: 1, per: 1, of: 'hand' }, to }, { op: 'status', id, n: { per: 1, of: `self:${id}` }, to },
  ])),
  cleanse: TOS.map((to) => ({ op: 'cleanse', to })),
  heal: TOS.map((to) => ({ op: 'heal', n: 5, to })),
  loseHp: [{ op: 'loseHp', n: 3, to: 'self' }, { op: 'loseHp', n: 99, to: 'self' }, { op: 'loseHp', n: { per: 1, of: 'hand' }, to: 'self' }],
  draw: [DRAW, { op: 'draw', n: -1 }, { op: 'draw', n: { base: 1, per: 1, of: 'piercesThisTurn', max: 4 } }, ...(['self', 'team', 'target', 'allies'] as const).map((to): Effect => ({ op: 'draw', n: 2, to }))],
  energy: [{ op: 'energy', n: -1 }, ...(['self', 'team', 'target', 'allies'] as const).map((to): Effect => ({ op: 'energy', n: 2, to }))],
  parts: [{ op: 'parts', n: 1 }, { op: 'parts', n: 2 }, { op: 'parts', n: -1 }],
  spendParts: [{ op: 'spendParts', n: 1, then: [DRAW] }, { op: 'spendParts', n: 3, then: [shot(ON)], else: [PLATING] }],
  spendAllParts: [{ op: 'spendAllParts', then: [shot({ dmg: { base: 4, per: 3, of: 'x' } })] }, { op: 'spendAllParts', then: [{ op: 'heal', n: { per: 1, of: 'x' }, to: 'self' }] }],
  addCard: (['hand', 'draw', 'discard'] as const).flatMap((where) => ([undefined, 'self', 'target', 'foes'] as const).flatMap((to): Effect[] => [
    { op: 'addCard', card: 'malus-rouille', where, ...(to ? { to } : {}) }, { op: 'addCard', card: 'casemate-tir', n: 2, where, upgraded: true, ...(to ? { to } : {}) },
  ])),
  handPick: (['exhaust', 'discard', 'upgrade', 'retain', 'toDrawTop', 'copy', 'free'] as const).flatMap((action) => [1, 2, 10].flatMap((n): Effect[] => [
    { op: 'handPick', action, n }, { op: 'handPick', action, n, random: true },
  ])),
  pilePick: (['draw', 'discard', 'exhaust'] as const).flatMap((from) => [undefined, ...keys(TYPES)].flatMap((type) => [1, 2].map((n): Effect => ({ op: 'pilePick', from, n, ...(type ? { type } : {}) })))),
  discover: (['casemate', 'billard', 'rempart', 'demonteur', 'neutral', 'malus', 'token'] as const).flatMap((pool) => [undefined, ...keys(TYPES)].flatMap((type): Effect[] => [
    { op: 'discover', pool, ...(type ? { type } : {}) }, { op: 'discover', pool, free: true, ...(type ? { type } : {}) },
  ])),
  stance: [{ op: 'stance', is: 'face' }, { op: 'stance', is: 'mobile' }],
  power: [
    { op: 'power', hook: { on: 'turnStart', do: [DRAW] } }, { op: 'power', hook: { on: 'turnStart', perCombat: 1, do: [{ op: 'energy', n: 1 }] } },
    { op: 'power', hook: { on: 'turnEnd', perCombat: 1, if: { k: 'stance', is: 'face' }, do: [PLATING] } },
  ],
  mod: [{ op: 'mod', mods: { bounces: 1 } }, { op: 'mod', mods: { pen: 1, dmg: 2, bounceDmg: 2, bouncePen: 1 } }],
  if: ALL_CONDS.flatMap((c): Effect[] => [{ op: 'if', c, then: [DRAW] }, { op: 'if', c, then: [shot(ON)], else: [PLATING, { op: 'if', c, then: [DRAW], else: [PLATING] }] }]),
  repeat: [
    { op: 'repeat', n: 2, do: [DRAW, PLATING] }, { op: 'repeat', n: { per: 1, of: 'x' }, do: [DRAW] }, { op: 'repeat', n: { per: 1, of: 'enemies' }, do: [shot()] },
    { op: 'repeat', n: { base: 1, per: 1, of: 'hand', max: 5 }, do: [DRAW] },
  ],
  turret: (['gatling', 'mortier', 'chalumeau', 'treuil'] as const).flatMap((kind): Effect[] => [{ op: 'turret', kind }, { op: 'turret', kind, level: 5 }, { op: 'turret', kind, n: 2 }]),
  turretGrow: [{ op: 'turretGrow', n: 1 }, { op: 'turretGrow', n: 2, kind: 'gatling' }, { op: 'turretGrow', n: 2, times: true }],
  turretFire: [{ op: 'turretFire' }, { op: 'turretFire', kind: 'mortier' }],
  detonate: [{ op: 'detonate', to: 'target' }, { op: 'detonate', to: 'foes' }],
  summon: [{ op: 'summon', enemy: 'inconnu' }, { op: 'summon', enemy: 'inconnu', n: 2 }],
  escape: [{ op: 'escape' }],
};
const ALL_EFFECTS: Effect[] = keys(EFFECTS).flatMap((op) => EFFECTS[op]);
const ENEMY_ONLY: ReadonlySet<Effect['op']> = new Set<Effect['op']>(['summon', 'escape']);
const PLAYER_ONLY: ReadonlySet<Effect['op']> = new Set<Effect['op']>(['parts', 'spendParts', 'spendAllParts', 'handPick', 'pilePick', 'discover', 'stance', 'turret', 'turretGrow', 'turretFire', 'detonate']);

const MODS: Record<keyof Mods, number[]> = {
  energy: [1, -1], draw: [1, 2, -1], maxHand: [2], pen: [1, -1], dmg: [1, 3, -2], flankPen: [2], breachPct: [5], overpenPct: [15], mineDmg: [4], pierceBounces: [1, 2], keepFire: [1], bounces: [1, 2, -1],
  bounceDmgPct: [25, 50], bounceDmg: [1, 2], bouncePen: [1], tearOnRicochet: [1], tearOnPierce: [2], wear: [-20, 20], armor: [1, -2], platingKept: [10], startPlating: [8],
  potionSlots: [1, 2, -1], shopPct: [-20, 10], rewardCards: [1, -1], restHealPct: [15], scrapPct: [25, -50], combatHeal: [6, -2], upgradedRewardsPct: [25, 100],
  noRestHeal: [1], noScrap: [1], retainHand: [1],
};
const RUN_EFFECTS: Record<RunEffect['op'], RunEffect[]> = {
  scrap: [{ op: 'scrap', n: 50 }, { op: 'scrap', n: -30 }],
  heal: [{ op: 'heal', n: 5 }, { op: 'heal', pct: 30 }, { op: 'heal', pct: 100 }, { op: 'heal', n: 5, pct: 10 }],
  hurt: [{ op: 'hurt', n: 5 }, { op: 'hurt', pct: 20 }],
  maxHp: [{ op: 'maxHp', n: 5 }, { op: 'maxHp', n: -4 }],
  relic: [{ op: 'relic' }, { op: 'relic', id: 'casemate-lunette' }, ...(['starter', 'common', 'uncommon', 'rare', 'boss', 'shop', 'event'] as const).map((rarity): RunEffect => ({ op: 'relic', rarity }))],
  loseRelic: [{ op: 'loseRelic' }],
  potion: [{ op: 'potion' }, { op: 'potion', id: Object.keys(POTIONS)[0]! }],
  gainCard: [{ op: 'gainCard', id: 'malus-rouille' }, { op: 'gainCard', id: 'casemate-tir', upgraded: true }],
  cardReward: [{ op: 'cardReward' }, { op: 'cardReward', pool: 'neutral', rarity: 'rare', upgraded: true }, ...(['starter', 'common', 'uncommon', 'special'] as const).map((rarity): RunEffect => ({ op: 'cardReward', rarity }))],
  deck: (['upgrade', 'remove', 'transform', 'duplicate'] as const).flatMap((action) => [1, 2].flatMap((n): RunEffect[] => [{ op: 'deck', action, n }, { op: 'deck', action, n, random: true }])),
  chance: [
    { op: 'chance', pct: 60, then: [{ op: 'scrap', n: 50 }], else: [{ op: 'hurt', n: 5 }] }, { op: 'chance', pct: 60, then: [{ op: 'scrap', n: 50 }] },
    { op: 'chance', pct: 60, then: [], else: [{ op: 'hurt', n: 5 }, { op: 'scrap', n: 5 }] },
  ],
};
const RUN_CONDS: Record<RunCond['k'], RunCond[]> = {
  scrap: [{ k: 'scrap', gte: 50 }], hp: [{ k: 'hp', gt: 10 }], hasRelics: [{ k: 'hasRelics', gte: 1 }, { k: 'hasRelics', gte: 2 }], hasPotion: [{ k: 'hasPotion' }],
  upgradable: [{ k: 'upgradable' }], tank: [{ k: 'tank', is: 'rempart' }],
};

const body = (effects: Effect[], over: Partial<CardBody> = {}): CardBody => ({ cost: 1, target: 'enemy', effects, ...over });
const fr = (effects: Effect[], type: CardType = 'shot', over: Partial<CardBody> = {}): string => plainText(describeBody(body(effects, over), type, 'fr')).replaceAll(NBSP, ' ');
const en = (effects: Effect[], type: CardType = 'shot', over: Partial<CardBody> = {}): string => plainText(describeBody(body(effects, over), type, 'en'));

// ─── Tests ────────────────────────────────────────────────────────────────────────────────────────
describe('phrases de référence', () => {
  it('décrit un tir et ses suites', () => {
    expect(fr([shot({ onRicochet: [DRAW] })])).toBe('Perforant. Inflige 9 dégâts, PEN 7 mm. À chaque ricochet : pioche 1 carte.');
    expect(en([shot({ onRicochet: [DRAW] })])).toBe('Armor-Piercing. Deal 9 damage, PEN 7 mm. On each ricochet: draw 1 card.');
    expect(fr([shot({ hits: 3, dmg: 4 })])).toBe('Perforant. Tire 3 obus de 4 dégâts, PEN 7 mm.');
    expect(en([shot({ hits: 3, dmg: 4 })])).toBe('Armor-Piercing. Fire 3 shells for 4 damage each, PEN 7 mm.');
    expect(fr([shot({ hits: { per: 1, of: 'x' } })])).toBe('Perforant. Tire X obus de 9 dégâts, PEN 7 mm.');
    expect(fr([shot({ to: 'foes', dmg: { base: 5, per: 1, of: 'ricochetsThisCombat', max: 25 } })])).toBe('Perforant. Inflige 5 dégâts à tous les ennemis, +1 par ricochet ce combat (maximum 25), PEN 7 mm.');
    expect(fr([shot({ dmg: { per: 1, of: 'plating' } })])).toBe('Perforant. Inflige des dégâts égaux à ton Renfort, PEN 7 mm.');
  });
  it('n’annonce ni dégâts ni PEN quand ils ne servent pas', () => {
    expect(fr([shot({ mods: { force: 'pierce' } })])).toBe('Perforant. Inflige 9 dégâts. Perce toujours.');
    expect(fr([shot({ mods: { force: 'ricochet' } })])).toBe('Perforant. Tire 1 obus qui ricoche toujours.');
  });
  it('fusionne les effets voisins de même verbe', () => {
    expect(fr([PLATING, { op: 'status', id: 'visee', n: 2, to: 'self' }])).toBe('Gagne 3 Renfort et 2 mm de Visée.');
    expect(fr([{ op: 'status', id: 'fissure', n: 2, to: 'target' }, { op: 'status', id: 'enraye', n: 1, to: 'target' }])).toBe('Applique 2 Fissuré et 1 Enrayé.');
    expect(fr([{ op: 'plating', n: 6, to: 'target' }, { op: 'draw', n: 1, to: 'target' }], 'maneuver', { target: 'ally' })).toBe('Un allié gagne 6 Renfort et pioche 1 carte.');
  });
  it('dit le tour concerné par un pouvoir à usage unique', () => {
    const once = (on: Trigger): Effect => ({ op: 'power', hook: { on, perCombat: 1, do: [{ op: 'energy', n: 1 }] } });
    expect(fr([once('turnStart')], 'maneuver')).toBe('Au début de ton prochain tour : gagne 1 Énergie.');
    // Le moteur garde pour le tour suivant l'énergie reçue en fin de tour : le texte le dit.
    expect(fr([once('turnEnd')], 'maneuver')).toBe('À la fin de ce tour : gagne 1 Énergie au tour suivant.');
  });
  it('situe au premier tour un hook d’artefact limité à une fois par combat', () => {
    expect(plainText(describeHooks([{ on: 'turnStart', perCombat: 1, do: [DRAW] }], 'en'))).toBe('At the start of the first turn: draw 1 card.');
  });
  it('double une altération, avec le bon possessif', () => {
    expect(fr([{ op: 'status', id: 'visee', n: { per: 1, of: 'self:visee' }, to: 'self' }])).toBe('Double ta Visée.');
    expect(fr([{ op: 'status', id: 'calibrage', n: { per: 1, of: 'self:calibrage' }, to: 'self' }])).toBe('Double ton Calibrage.');
  });
  it('fond le type et le coût de la carte dans le déclencheur', () => {
    const played = (c: Cond, every?: number): Hook[] => [{ on: 'cardPlayed', if: c, ...(every ? { every } : {}), do: [DRAW] }];
    const read = (hooks: Hook[]): string => plainText(describeHooks(hooks, 'fr')).replaceAll(NBSP, ' ');
    expect(read(played({ k: 'cardType', is: 'shot' }, 3))).toBe('Tous les 3 Tirs joués : pioche 1 carte.');
    expect(read(played({ k: 'all', cs: [{ k: 'cardType', is: 'maneuver' }, { k: 'cardCost', gte: 2 }] }))).toBe('Quand tu joues une Manœuvre qui coûte 2 ou plus : pioche 1 carte.');
  });
  it('passe à la troisième personne pour un ennemi', () => {
    const move = { effects: [shot(), { op: 'status', id: 'enraye', n: 1, to: 'foes' }, { op: 'plating', n: 6, to: 'self' }] satisfies Effect[] };
    expect(plainText(describeMove(move, 'fr'))).toBe('Inflige 9 dégâts, PEN 7 mm. Applique 1 Enrayé à tous les joueurs. Gagne 6 Renfort.');
    expect(plainText(describeMove(move, 'en'))).toBe('Deals 9 damage, PEN 7 mm. Applies 1 Jammed to all players. Gains 6 Plating.');
  });
  it('ordonne les particularités : Innée et Conservée d’abord, Épuise à la fin', () => {
    expect(fr([DRAW], 'maneuver', { innate: true, retain: true, exhaust: true })).toBe('Innée. Conservée. Pioche 1 carte. Épuise.');
    expect(fr([], 'malus', { cost: 'unplayable', ethereal: true, inHand: [{ on: 'turnEnd', do: [{ op: 'loseHp', n: 2, to: 'self' }] }] }))
      .toBe('Injouable. Volatile. En main, à la fin de ton tour : perds 2 PV.');
  });
});

describe('phrases sans équivoque', () => {
  const ally = { target: 'ally' } as const;
  const me: Effect = { op: 'plating', n: 3, to: 'self' };
  it('dit « toi » après avoir parlé d’un seul autre : « gagne » vaudrait pour les deux', () => {
    const give: Effect = { op: 'plating', n: 9, to: 'target' };
    expect(fr([give, me], 'maneuver', ally)).toBe('Un allié gagne 9 Renfort. Toi, tu gagnes 3 Renfort.');
    expect(en([give, me], 'maneuver', ally)).toBe('An ally gains 9 Plating. Gain 3 Plating.');
    expect(fr([give, me, DRAW], 'maneuver', ally)).toBe('Un allié gagne 9 Renfort. Toi, tu gagnes 3 Renfort. Pioche 1 carte.');
    expect(fr([{ op: 'plating', n: 7, to: 'team' }, DRAW], 'maneuver', { target: 'none' })).toBe('Toute l’équipe gagne 7 Renfort. Toi, tu pioches 1 carte.');
    expect(fr([me, give], 'maneuver', ally)).toBe('Gagne 3 Renfort. Un allié gagne 9 Renfort.');
    expect(fr([{ op: 'plating', n: 7, to: 'allies' }, me], 'maneuver', { target: 'none' })).toBe('Tes alliés gagnent 7 Renfort. Gagne 3 Renfort.');
  });
  it('« à chaque ennemi détruit » : un seul obus peut en traverser plusieurs', () => {
    expect(fr([shot({ onKill: [{ op: 'energy', n: 2 }] })])).toBe('Perforant. Inflige 9 dégâts, PEN 7 mm. À chaque ennemi détruit : gagne 2 Énergie.');
    expect(en([shot({ onKill: [{ op: 'energy', n: 2 }] })])).toBe('Armor-Piercing. Deal 9 damage, PEN 7 mm. For each enemy destroyed: gain 2 Energy.');
  });
  it('« arrache tout le Blindage » plutôt que « 1 par point »', () => {
    const all = (to: 'target' | 'foes'): Effect => ({ op: 'tear', n: { per: 1, of: 'targetArmor' }, to });
    expect(fr([all('target')], 'maneuver')).toBe('Arrache tout le Blindage de la cible.');
    expect(en([all('target')], 'maneuver')).toBe('Strip all of the target’s Armor.');
    expect(fr([all('foes')], 'maneuver')).toBe('Arrache tout le Blindage de tous les ennemis.');
  });
  it('répète la conjonction : « si … et que … »', () => {
    const c: Cond = { k: 'all', cs: [{ k: 'lastShot', is: 'ricochet' }, { k: 'counter', of: 'shotsThisTurn', lte: 5 }, { k: 'counter', of: 'enemies', gte: 2 }] };
    expect(fr([shot(), { op: 'if', c, then: [DRAW] }])).toBe('Perforant. Inflige 9 dégâts, PEN 7 mm. Si l’obus a ricoché et que tu as joué au plus 5 Tirs ce tour et qu’il y a au moins 2 ennemis : pioche 1 carte.');
  });
  it('explique « Transforme » et ce que compte « Arracher »', () => {
    for (const lang of LANGS) {
      expect(keywordsIn(describeRunEffects([{ op: 'deck', action: 'transform', n: 1 }], lang), lang)).toEqual(['transformer']);
      expect(KEYWORDS.arracher!.text[lang]).toMatch(/ricoche|ricochet/);
      for (const id of ['pieces', 'recuperation']) expect(KEYWORDS[id]!.text[lang], id).toMatch(/ricochets/);
      expect(TANKS.demonteur.signature[lang]).toMatch(/ricochets/);
    }
  });
  it('un artefact exigé s’entend en plus de celui de départ', () => {
    expect(describeRunCond({ k: 'hasRelics', gte: 1 }, 'fr')).toBe('Il faut au moins 1 artefact en plus de celui de départ.');
    expect(describeRunCond({ k: 'hasRelics', gte: 1 }, 'en')).toBe('Requires at least 1 relic besides your starter.');
  });
  it('dit pour combien de tours adverses une protection vaut encore', () => {
    expect(describeStatus('fumigene', 1, 'fr')).toBe(`Les obus tirés sur ce tank ont −40 mm de PEN, pendant le prochain tour adverse.`);
    expect(describeStatus('fumigene', 2, 'en')).toBe('Shells fired at this tank have −40 mm PEN, for the next 2 opposing turns.');
    expect(describeStatus('blocage', 1, 'fr')).toBe('Le Renfort ne disparaît pas au début du prochain tour.');
    // Une altération négative, elle, s'arrête à la fin du tour de celui qui la porte.
    expect(describeStatus('fissure', 1, 'fr')).toMatch(/S’arrête à la fin de son tour\.$/);
  });
  it('« 2 fois » ou un total, jamais la même phrase deux fois de suite', () => {
    const say = (effects: RunEffect[]): string => plainText(describeEventOption({ effects }, 'fr')).replaceAll(NBSP, ' ');
    expect(say([{ op: 'scrap', n: -40 }, { op: 'potion' }, { op: 'potion' }])).toBe('Perds 40 Ferraille. Obtiens 2 ravitaillements.');
    expect(say([{ op: 'cardReward' }, { op: 'cardReward' }])).toBe('2 fois, choisis une carte parmi 3.');
    expect(say([{ op: 'gainCard', id: 'malus-rouille' }, { op: 'gainCard', id: 'malus-rouille' }])).toBe('Ajoute 2 « Rouille » à ton deck.');
  });
});

describe('balayage du contrat', () => {
  it('sait dire chaque effet d’une carte, seul puis imbriqué', () => {
    proofread((function* () {
      for (const lang of LANGS) {
        for (const e of ALL_EFFECTS) {
          if (ENEMY_ONLY.has(e.op)) continue;
          const label = JSON.stringify(e).slice(0, 160);
          for (const type of ['shot', 'system'] as const) yield [label, describeBody(body([e]), type, lang), lang];
          yield [`allié ${label}`, describeBody(body([e, e], { target: 'ally' }), 'maneuver', lang), lang];
          yield [`imbriqué ${label}`, describeBody(body([shot({ onPierce: [e], onRicochet: [e, DRAW], onKill: [PLATING, e] })]), 'shot', lang), lang];
        }
      }
    })());
  });
  it('sait dire chaque effet d’un ennemi', () => {
    proofread((function* () {
      for (const lang of LANGS) for (const e of ALL_EFFECTS) {
        if (PLAYER_ONLY.has(e.op) || (e.op === 'status' && typeof e.n !== 'number')) continue;
        yield [JSON.stringify(e).slice(0, 160), describeMove({ effects: [e] }, lang), lang];
      }
    })());
  });
  it('sait dire chaque déclencheur, avec limites et conditions', () => {
    const limits: Partial<Hook>[] = [
      {}, { every: 2 }, { every: 3 }, { perTurn: 1 }, { perTurn: 2 }, { perCombat: 1 }, { perCombat: 3 }, { perTurn: 1, perCombat: 2 }, { onTurn: 1 }, { onTurn: 3 }, { every: 11, perTurn: 1 },
    ];
    const effects: Effect[] = [DRAW, { op: 'energy', n: 1 }, { op: 'damage', n: 3, to: 'target' }, { op: 'plating', n: { per: 1, of: 'x' }, to: 'self' }, { op: 'status', id: 'incendie', n: 2, to: 'target' }];
    proofread((function* () {
      for (const lang of LANGS) for (const pov of ['you', 'foe'] as const) for (const on of keys(TRIGGERS)) {
        for (const limit of limits) yield [`${pov} ${on} ${JSON.stringify(limit)}`, describeHooks([{ on, ...limit, do: effects }], lang, pov), lang];
        for (const c of ALL_CONDS) yield [`${pov} ${on} ${JSON.stringify(c)}`, describeHooks([{ on, if: c, do: [DRAW] }], lang, pov), lang];
      }
    })());
  });
  it('sait dire chaque modificateur, dans les deux sens', () => {
    proofread((function* () {
      for (const lang of LANGS) for (const pov of ['you', 'foe'] as const) for (const key of keys(MODS)) for (const n of MODS[key]) {
        yield [`${key} ${n}`, describeMods({ [key]: n } as Mods, lang, pov), lang];
      }
    })());
    expect(describeMods({}, 'fr')).toBe('');
  });
  it('sait dire chaque conséquence hors combat', () => {
    proofread((function* () {
      for (const lang of LANGS) {
        for (const op of keys(RUN_EFFECTS)) for (const e of RUN_EFFECTS[op]) {
          yield [JSON.stringify(e), describeRunEffects([e], lang), lang];
          yield [`×3 ${JSON.stringify(e)}`, describeRunEffects([e, e, e], lang), lang];
        }
        for (const k of keys(RUN_CONDS)) for (const c of RUN_CONDS[k]) yield [JSON.stringify(c), describeRunCond(c, lang), lang];
      }
    })());
  });
  it('sait dire chaque altération, et la définit comme mot-clé', () => {
    proofread((function* () {
      for (const lang of LANGS) for (const id of STATUS_IDS) for (const n of [1, 2, 5]) yield [`${id} ${n}`, plainText(describeStatus(id, n, lang)).replace(/ %/g, `${NBSP}%`), lang];
    })());
    for (const id of STATUS_IDS) {
      expect(KEYWORDS[id]?.name).toEqual(STATUSES[id].name);
      for (const lang of LANGS) expect(keywordOf(STATUSES[id].name[lang], lang)).toBe(id);
    }
  });
  it('explique au moins un effet de chaque carte, les mêmes dans les deux langues', () => {
    for (const id of Object.keys(CARDS)) for (const up of [false, true]) {
      const [fr, en] = LANGS.map((lang) => termsIn(describeCard({ id, up }, lang), lang).sort());
      expect(fr!.length, id).toBeGreaterThan(0);
      expect(fr, id).toEqual(en);
    }
  });
  it('définit chaque mot-clé proprement et sans doublon', () => {
    proofread((function* () { for (const lang of LANGS) for (const [id, k] of Object.entries(KEYWORDS)) yield [id, k.text[lang], lang]; for (const lang of LANGS) for (const [id, k] of Object.entries(CARD_TYPE_TEXTS)) yield [id, k[lang], lang]; })());
    for (const lang of LANGS) {
      const names = Object.values(KEYWORDS).map((k) => k.name[lang].toLowerCase());
      expect(new Set(names).size).toBe(names.length);
    }
    expect(termsIn('Inflige {dmg:9} dégâts, PEN {pen:5}. Gagne 2 **Visée**. Pioche 1 carte.', 'fr')).toEqual(['pen', 'ricochet', 'visee', 'pioche']);
    expect(keywordsIn('Gagne {plating:5} **Renfort** et 2 **Visée**. **Épuise**. Encore du **Renfort**.', 'fr')).toEqual(['renfort', 'visee', 'epuise']);
  });
});

describe('valeurs courantes', () => {
  const card: CardDef = {
    id: 'test-valeurs', pool: 'neutral', rarity: 'common', type: 'shot', name: { fr: 'Essai', en: 'Test' }, art: '', cost: 1, target: 'enemy',
    effects: [
      shot({ onRicochet: [PLATING] }), { op: 'damage', n: 2, to: 'target' }, shot({ dmg: { base: 6, per: 2, of: 'self:visee', max: 26 }, pen: { base: 4, per: 1, of: 'hand' } }),
      { op: 'plating', n: { per: 1, of: 'hand' }, to: 'self' },
    ],
  };
  let undo: () => void = () => {};
  beforeAll(() => { undo = registerForTest({ cards: [card] }); });
  afterAll(() => undo());

  it('remplace les valeurs dans l’ordre de lecture', () => {
    const text = describeCard({ id: card.id, up: false }, 'fr', { dmg: [12, 2, 14], pen: [9, 8], plating: [6, 5] });
    expect(plainText(text).replaceAll(NBSP, ' ')).toBe(
      'Perforant. Inflige 12 dégâts, PEN 9 mm. À chaque ricochet : gagne 6 Renfort. Inflige 2 dégâts directs. Inflige 6 dégâts, +2 par mm de Visée (maximum 26, 14 actuellement), '
      + 'PEN 4 mm, +1 mm par carte en main (8 actuellement). Gagne 1 Renfort par carte en main (5 actuellement).');
  });
  it('garde les mêmes balises avec ou sans valeurs, pour que l’interface les compare une à une', () => {
    const tags = (text: string): string[] => [...text.matchAll(/\{(\w+):/g)].map((m) => m[1] ?? '');
    for (const def of Object.values(CARDS)) for (const up of def.up ? [false, true] : [false]) for (const lang of LANGS) {
      const live = cardNumbers(null, '', { uid: 'c0', id: def.id, up });
      expect(tags(describeCard({ id: def.id, up }, lang, live)), def.id).toEqual(tags(describeCard({ id: def.id, up }, lang)));
    }
  });
  it('donne le texte imprimé quand les valeurs sont celles de la carte', () => {
    for (const def of Object.values(CARDS)) {
      const { base } = cardNumbers(null, '', { uid: 'c0', id: def.id, up: false });
      const live = plainText(describeCard({ id: def.id, up: false }, 'fr', base)).replace(/ \(\d+ actuellement\)|, \d+ actuellement/g, '');
      expect(live, def.id).toBe(plainText(describeCard({ id: def.id, up: false }, 'fr')));
    }
  });
});

describe('tout le contenu du jeu', () => {
  it('cartes, grises et peintes', () => {
    proofread((function* () {
      for (const lang of LANGS) for (const def of Object.values(CARDS)) {
        // Une panne sans effet ni particularité n'a rien à dire.
        const silent = def.effects.length === 0 && !def.inHand && def.cost !== 'unplayable' && !def.exhaust;
        if (!silent) yield [def.id, describeCard({ id: def.id, up: false }, lang), lang];
        if (def.up) yield [`${def.id}+`, describeCard({ id: def.id, up: true }, lang), lang];
      }
    })());
  });
  it('tient sur une carte : 230 caractères au plus', () => {
    const long = LANGS.flatMap((lang) => Object.values(CARDS).flatMap((def) => [false, true].map((up) => plainText(describeCard({ id: def.id, up }, lang))))).filter((t) => t.length > 230);
    expect(long).toEqual([]);
  });
  it('artefacts et ravitaillements', () => {
    proofread((function* () {
      for (const lang of LANGS) {
        for (const def of Object.values(RELICS)) yield [def.id, describeRelic(def, lang), lang];
        for (const def of Object.values(POTIONS)) yield [def.id, describePotion(def, lang), lang];
      }
    })());
  });
  it('actions et particularités des ennemis', () => {
    proofread((function* () {
      for (const lang of LANGS) for (const def of Object.values(ENEMIES)) {
        const traits = describeEnemyTraits(def, lang);
        if (def.hooks?.length || def.startPlating || Object.keys(def.startStatuses ?? {}).length > 0) expect(traits, def.id).not.toBe('');
        if (traits) yield [def.id, traits, lang];
        for (const move of def.moves) if (move.effects.length > 0) yield [`${def.id}/${move.id}`, describeMove(move, lang), lang];
      }
    })());
  });
  it('choix d’événement', () => {
    proofread((function* () {
      for (const lang of LANGS) for (const def of Object.values(EVENTS)) for (const [i, o] of def.options.entries()) {
        if (o.effects.length > 0) yield [`${def.id}/${i}`, describeEventOption(o, lang), lang];
        if (o.if) yield [`${def.id}/${i} si`, describeRunCond(o.if, lang), lang];
      }
    })());
  });
  it('règles des tanks', () => {
    proofread((function* () { for (const lang of LANGS) for (const def of Object.values(TANKS)) { yield [def.id, def.signature[lang], lang]; yield [def.id, def.pitch[lang], lang]; } })());
  });
});
