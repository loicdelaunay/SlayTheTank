/** Contrôle du contenu en données : cartes neutres, pannes, artefacts et ravitaillements (SPEC § 5). */
import { describe, expect, it } from 'vitest';
import type { CardBody, CardDef, Cond, Counter, Effect, Hook, L10n, Mods, PotionDef, RelicDef, RunEffect, StatusId, Trigger, Val } from '../src/types.ts';
import cards from '../src/content/cards-neutral.ts';
import relics from '../src/content/relics.ts';
import potions from '../src/content/potions.ts';

const neutral = cards.filter((c) => c.pool === 'neutral');
const malus = cards.filter((c) => c.pool === 'malus');
const cardIds = new Set(cards.map((c) => c.id));

const STATUS_IDS: readonly StatusId[] = [
  'puissance', 'calibrage', 'visee', 'cadence', 'elan', 'reactif', 'fumigene', 'reparation', 'vernis', 'soudure', 'blocage',
  'fissure', 'enraye', 'dessoude', 'incendie', 'dechenille', 'aveugle', 'breche', 'mine',
];
/** Altérations négatives à durée : posées par le joueur sur lui-même, elles perdent 1 avant le tour ennemi. */
const COVERS_ENEMY_TURN: readonly StatusId[] = ['fissure', 'dessoude'];
/** Déclencheurs qui fournissent une cible (types.ts). */
const TARGETED: readonly Trigger[] = ['cardPlayed', 'pierce', 'ricochet', 'pierced', 'deflect', 'kill', 'tear', 'crossfire'];
const COUNTS_X: readonly Trigger[] = ['tear', 'hpLost', 'mine'];

// ─── Parcours des effets ──────────────────────────────────────────────────────────────────────────
/** Ce que le contexte fournit aux effets : une cible ennemie ou alliée, le compteur x, un tir déjà résolu. */
interface Ctx { target: 'enemy' | 'ally' | null; x: boolean; shot: boolean; inHook: boolean }
interface Problem { at: string; why: string }

const countersOf = (v: Val | undefined): Counter[] => (v === undefined || typeof v === 'number' ? [] : [v.of]);

function checkCounter(of: Counter, ctx: Ctx, at: string, out: Problem[]): void {
  if (of === 'x' && !ctx.x) out.push({ at, why: 'compteur x sans valeur' });
  if (of.startsWith('target') && !ctx.target) out.push({ at, why: `compteur ${of} sans cible` });
}
function checkCond(c: Cond, ctx: Ctx, at: string, out: Problem[]): void {
  switch (c.k) {
    case 'counter':
      if (c.gte === undefined && c.lte === undefined) out.push({ at, why: 'condition sans borne' });
      checkCounter(c.of, ctx, at, out);
      break;
    case 'lastShot': if (!ctx.shot) out.push({ at, why: 'lastShot sans tir avant' }); break;
    case 'targetIntent': case 'targetTouchedByAlly': if (ctx.target !== 'enemy') out.push({ at, why: `${c.k} sans cible ennemie` }); break;
    case 'cardType': case 'cardCost': if (!ctx.inHook) out.push({ at, why: `${c.k} hors déclencheur` }); break;
    case 'not': checkCond(c.c, ctx, at, out); break;
    case 'all': case 'any': for (const sub of c.cs) checkCond(sub, ctx, at, out); break;
    case 'stance': case 'solo': break;
  }
}
/** Peut-elle relancer le même déclencheur ? Dans ce cas il faut une limite. */
const REFIRES: Partial<Record<Trigger, readonly Effect['op'][]>> = {
  platingGained: ['plating'], tear: ['tear'], pierce: ['shot'], ricochet: ['shot'], hpLost: ['loseHp'],
};
function checkHook(h: Hook, at: string, out: Problem[]): void {
  const ctx: Ctx = { target: TARGETED.includes(h.on) ? 'enemy' : null, x: COUNTS_X.includes(h.on), shot: false, inHook: true };
  if (h.do.length === 0) out.push({ at, why: 'déclencheur sans effet' });
  if (h.onTurn !== undefined && h.on !== 'turnStart' && h.on !== 'turnEnd') out.push({ at, why: 'onTurn hors turnStart/turnEnd' });
  if (h.if) {
    checkCond(h.if, ctx, at, out);
    if (JSON.stringify(h.if).match(/"k":"card(Type|Cost)"/) && h.on !== 'cardPlayed') out.push({ at, why: 'condition de carte hors cardPlayed' });
  }
  const limited = h.perTurn !== undefined || h.perCombat !== undefined || h.every !== undefined;
  if (!limited && h.do.some((e) => REFIRES[h.on]?.includes(e.op))) out.push({ at, why: `${h.on} peut se relancer sans limite` });
  walk(h.do, ctx, `${at} > ${h.on}`, out);
}
/** Un choix de carte dans un déclencheur interromprait un tour en cours. */
const opensChoice = (e: Effect): boolean => (e.op === 'handPick' && !e.random) || e.op === 'pilePick' || e.op === 'discover';

function walk(effects: Effect[], ctx: Ctx, at: string, out: Problem[]): void {
  let shot = ctx.shot;
  for (const e of effects) {
    const here = `${at} > ${e.op}`;
    const cx: Ctx = { ...ctx, shot };
    const no = (why: string): void => { out.push({ at: here, why }); };
    if (ctx.inHook && opensChoice(e)) no('ouvre un choix dans un déclencheur');
    if ('n' in e) for (const of of countersOf(e.n)) checkCounter(of, cx, here, out);
    if ('to' in e && e.to === 'target' && !ctx.target) no('to:target sans cible');
    if ('n' in e && typeof e.n === 'number' && e.op !== 'armor' && e.n <= 0) no('valeur nulle ou négative');
    switch (e.op) {
      case 'shot': {
        if ((e.to ?? 'target') === 'target' && ctx.target !== 'enemy') no('tir sans cible ennemie');
        for (const v of [e.dmg, e.pen, e.hits]) for (const of of countersOf(v)) checkCounter(of, cx, here, out);
        const hit: Ctx = { ...cx, target: 'enemy', shot: true };
        for (const sub of [e.onPierce, e.onRicochet, e.onKill]) if (sub) walk(sub, hit, here, out);
        shot = true;
        break;
      }
      case 'damage': case 'tear':
        if (e.to === 'self' || e.to === 'team' || e.to === 'allies' || (e.to === 'target' && ctx.target === 'ally')) no('blesse son propre camp');
        break;
      case 'status':
        if (!STATUS_IDS.includes(e.id)) no(`altération inconnue ${e.id}`);
        if (e.to === 'self' && COVERS_ENEMY_TURN.includes(e.id) && typeof e.n === 'number' && e.n < 2) no(`${e.id} expire avant le tour ennemi`);
        break;
      case 'addCard': if (!cardIds.has(e.card)) no(`carte inconnue ${e.card}`); break;
      case 'power': checkHook(e.hook, here, out); break;
      case 'mod': if (Object.keys(e.mods).length === 0) no('mod vide'); break;
      case 'if': checkCond(e.c, cx, here, out); walk(e.then, cx, here, out); if (e.else) walk(e.else, cx, here, out); break;
      case 'repeat': walk(e.do, cx, here, out); break;
      case 'spendParts': walk(e.then, cx, here, out); if (e.else) walk(e.else, cx, here, out); break;
      case 'spendAllParts': walk(e.then, { ...cx, x: true }, here, out); break;
      case 'summon': case 'escape': no('effet réservé aux ennemis'); break;
      default: break;
    }
  }
}
function checkBody(b: CardBody, at: string): Problem[] {
  const out: Problem[] = [];
  walk(b.effects, { target: b.target === 'none' ? null : b.target, x: b.cost === 'X', shot: false, inHook: false }, at, out);
  for (const h of b.inHand ?? []) checkHook(h, `${at} > main`, out);
  return out;
}
function checkRunEffects(list: RunEffect[], at: string): Problem[] {
  return list.flatMap((e): Problem[] => {
    switch (e.op) {
      case 'relic': return e.id && !relics.some((r) => r.id === e.id) ? [{ at, why: `artefact inconnu ${e.id}` }] : [];
      case 'potion': return e.id && !potions.some((p) => p.id === e.id) ? [{ at, why: `ravitaillement inconnu ${e.id}` }] : [];
      case 'gainCard': return cardIds.has(e.id) ? [] : [{ at, why: `carte inconnue ${e.id}` }];
      case 'chance': return [...checkRunEffects(e.then, at), ...checkRunEffects(e.else ?? [], at)];
      default: return [];
    }
  });
}
/** La carte a-t-elle un effet qui vise vraiment la cible demandée au joueur ? */
const usesTarget = (effects: Effect[]): boolean => effects.some((e) => {
  if (e.op === 'shot') return (e.to ?? 'target') === 'target';
  if (e.op === 'if') return usesTarget(e.then) || usesTarget(e.else ?? []);
  if (e.op === 'repeat') return usesTarget(e.do);
  return 'to' in e && e.to === 'target';
});

const bodyOf = (c: CardDef, up: boolean): CardBody => (up && c.up ? { ...c, ...c.up } : c);
const pickBody = (b: CardBody): string =>
  JSON.stringify([b.cost, b.target, b.effects, b.inHand ?? [], !!b.exhaust, !!b.ethereal, !!b.retain, !!b.innate]);
const count = <T>(list: readonly T[], f: (x: T) => boolean): number => list.filter(f).length;
const dup = (list: readonly string[]): string[] => list.filter((x, i) => list.indexOf(x) !== i);

// ─── Quotas ───────────────────────────────────────────────────────────────────────────────────────
describe('quotas de SPEC § 5', () => {
  it('28 cartes neutres : 12 communes, 10 peu communes, 6 rares, dont 6 coop', () => {
    expect(neutral).toHaveLength(28);
    expect(['common', 'uncommon', 'rare'].map((r) => count(neutral, (c) => c.rarity === r))).toEqual([12, 10, 6]);
    expect(count(neutral, (c) => c.coopOnly === true)).toBe(6);
  });
  it('12 pannes, dont les cinq que les ennemis utilisent', () => {
    expect(malus).toHaveLength(12);
    expect(cards).toHaveLength(40);
    for (const id of ['malus-rouille', 'malus-bavure', 'malus-eclat', 'malus-surchauffe', 'malus-enrayage']) expect(cardIds.has(id), id).toBe(true);
  });
  it('80 artefacts et 11 canons par rareté, 2 réservés par tank hors départ, 5 coop', () => {
    expect(relics).toHaveLength(91);
    const by = (r: RelicDef['rarity']): number => count(relics, (x) => x.rarity === r);
    expect({ starter: by('starter'), common: by('common'), uncommon: by('uncommon'), rare: by('rare'), boss: by('boss'), shop: by('shop'), event: by('event'), gun: by('gun') })
      .toEqual({ starter: 4, common: 22, uncommon: 18, rare: 14, boss: 10, shop: 7, event: 5, gun: 11 });
    for (const tank of ['casemate', 'billard', 'rempart', 'demonteur'] as const) {
      expect(count(relics, (r) => r.tank === tank && r.rarity === 'starter'), tank).toBe(1);
      expect(count(relics, (r) => r.tank === tank && r.rarity !== 'starter' && r.rarity !== 'gun'), tank).toBe(2);
    }
    expect(count(relics, (r) => r.coopOnly === true)).toBe(5);
  });
  it('les ids attendus par les autres fichiers existent', () => {
    const ids = new Map(relics.map((r) => [r.id, r]));
    const starters = { 'casemate-lunette': 'casemate', 'billard-craie': 'billard', 'rempart-plaque': 'rempart', 'demonteur-pince': 'demonteur' };
    for (const [id, tank] of Object.entries(starters)) expect(ids.get(id), id).toMatchObject({ rarity: 'starter', tank });
    for (const id of ['evt-notice-manquante', 'evt-figurine-chef', 'evt-tube-de-colle', 'evt-decalque-rare', 'evt-loupe-felee']) {
      expect(ids.get(id)?.rarity, id).toBe('event');
    }
  });
  it('20 ravitaillements : 9 communs, 7 peu communs, 4 rares', () => {
    expect(potions).toHaveLength(20);
    expect(['common', 'uncommon', 'rare'].map((r) => count(potions, (p) => p.rarity === r))).toEqual([9, 7, 4]);
  });
});

// ─── Ids, noms, textes, prompts ───────────────────────────────────────────────────────────────────
describe('ids, noms et illustrations', () => {
  const all: { id: string; name: L10n; art: string; flavor?: L10n }[] = [...cards, ...relics, ...potions];

  it('ids en kebab-case, uniques, avec le bon préfixe', () => {
    expect(dup(all.map((d) => d.id))).toEqual([]);
    for (const d of all) expect(d.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)+$/);
    for (const c of cards) expect(c.id.startsWith(`${c.pool}-`), c.id).toBe(true);
    for (const p of potions) expect(p.id.startsWith('potion-'), p.id).toBe(true);
    for (const r of relics) {
      const prefix = r.rarity === 'gun' ? 'gun' : r.tank ?? { boss: 'boss', shop: 'shop', event: 'evt' }[r.rarity as 'boss' | 'shop' | 'event'] ?? 'relic';
      expect(r.id.startsWith(`${prefix}-`), r.id).toBe(true);
    }
  });
  it('noms FR et EN présents, courts et uniques', () => {
    for (const lang of ['fr', 'en'] as const) {
      expect(dup(all.map((d) => d.name[lang].toLowerCase())), lang).toEqual([]);
      for (const d of all) {
        expect(d.name[lang].trim().length, `${d.id} ${lang}`).toBeGreaterThan(2);
        expect(d.name[lang].length, `${d.id} ${lang}`).toBeLessThanOrEqual(24);
        if (d.flavor) expect(d.flavor[lang].trim().length, `${d.id} ${lang}`).toBeGreaterThan(5);
      }
    }
    expect(dup(all.flatMap((d) => (d.flavor ? [d.flavor.fr] : [])))).toEqual([]);
  });
  it('prompts en anglais, 15 à 35 mots, uniques, sans élément interdit', () => {
    const banned = /\b(flags?|cross(es)?|stars?|insignias?|swastikas?|logos?|emblems?|letters?|words?|text|caption|panzer|tiger|sherman|abrams|leopard)\b/i;
    expect(dup(all.map((d) => d.art))).toEqual([]);
    for (const d of all) {
      const words = d.art.trim().split(/\s+/).length;
      expect(words, `${d.id} : ${words} mots`).toBeGreaterThanOrEqual(15);
      expect(words, `${d.id} : ${words} mots`).toBeLessThanOrEqual(35);
      expect(d.art, d.id).not.toMatch(banned);
      expect(d.art, d.id).toMatch(/^[\x20-\x7e]+$/);
    }
  });
});

// ─── Cohérence des effets ─────────────────────────────────────────────────────────────────────────
describe('cartes', () => {
  it('effets, cibles et références cohérents, carte grise comme carte peinte', () => {
    expect(cards.flatMap((c) => [...checkBody(bodyOf(c, false), c.id), ...(c.up ? checkBody(bodyOf(c, true), `${c.id}+`) : [])])).toEqual([]);
  });
  it('une cible n\'est demandée que si elle sert', () => {
    for (const c of cards) for (const up of [false, true]) {
      const b = bodyOf(c, up);
      expect(usesTarget(b.effects), c.id).toBe(b.target !== 'none');
    }
  });
  it('chaque carte neutre se peint et la peinture change quelque chose', () => {
    for (const c of neutral) {
      expect(c.up, c.id).toBeDefined();
      expect(pickBody(bodyOf(c, true)), c.id).not.toBe(pickBody(bodyOf(c, false)));
    }
  });
  it('type, rareté et contenu s\'accordent', () => {
    for (const c of neutral) {
      expect(c.effects.length, c.id).toBeGreaterThan(0);
      expect(c.effects.some((e) => e.op === 'shot'), c.id).toBe(c.type === 'shot');
      expect(c.effects.every((e) => e.op !== 'power' && e.op !== 'mod') || c.type === 'system', c.id).toBe(true);
      if (typeof c.cost === 'number') expect(c.cost, c.id).toBeGreaterThanOrEqual(0);
      expect(c.cost, c.id).not.toBe('unplayable');
    }
    for (const type of ['shot', 'maneuver', 'system'] as const) expect(count(neutral, (c) => c.type === type), type).toBeGreaterThanOrEqual(5);
  });
  it('les pannes gênent, ne se peignent pas et ne sortent jamais en butin', () => {
    for (const c of malus) {
      expect(c, c.id).toMatchObject({ type: 'malus', rarity: 'special', target: 'none' });
      expect(c.up, c.id).toBeUndefined();
      const paid = typeof c.cost === 'number' && (c.cost > 0 || c.effects.some((e) => e.op === 'loseHp'));
      expect(c.cost === 'unplayable' || paid, c.id).toBe(true);
      if (c.cost === 'unplayable') expect(c.effects, c.id).toEqual([]);
      else expect(c.exhaust, c.id).toBe(true);
    }
  });
});

/** Modificateurs dont une valeur positive gêne le joueur ; pour les autres, c'est une valeur négative. */
const BAD_WHEN_POSITIVE: readonly (keyof Mods)[] = ['wear', 'shopPct', 'noRestHeal', 'noScrap'];
const isBadMod = (k: keyof Mods, n: number): boolean => (BAD_WHEN_POSITIVE.includes(k) ? n > 0 : n < 0);
const isBadEffect = (e: Effect): boolean =>
  (e.op === 'addCard' && e.card.startsWith('malus-')) || (e.op === 'armor' && e.to === 'foes' && typeof e.n === 'number' && e.n > 0)
  || (e.op === 'status' && e.to === 'self' && STATUS_IDS.indexOf(e.id) >= STATUS_IDS.indexOf('fissure')) || e.op === 'loseHp';

describe('artefacts', () => {
  it('déclencheurs, cibles et références cohérents', () => {
    const out: Problem[] = [];
    for (const r of relics) {
      for (const h of r.hooks ?? []) checkHook(h, r.id, out);
      out.push(...checkRunEffects(r.onPickup ?? [], r.id));
    }
    expect(out).toEqual([]);
  });
  it('chacun fait quelque chose, et jamais la même chose qu\'un autre', () => {
    for (const r of relics) {
      const mods = Object.values(r.mods ?? {});
      expect((r.hooks?.length ?? 0) + mods.length + (r.onPickup?.length ?? 0), r.id).toBeGreaterThan(0);
      expect(mods.every((n) => n !== 0), r.id).toBe(true);
    }
    expect(dup(relics.map((r) => JSON.stringify([r.hooks ?? [], r.mods ?? {}, r.onPickup ?? []])))).toEqual([]);
  });
  it('les artefacts de boss ont un avantage et une contrepartie', () => {
    for (const r of relics.filter((x) => x.rarity === 'boss')) {
      const mods = Object.entries(r.mods ?? {}) as [keyof Mods, number][];
      const effects = (r.hooks ?? []).flatMap((h) => h.do);
      expect(mods.some(([k, n]) => isBadMod(k, n)) || effects.some(isBadEffect), `${r.id} : contrepartie`).toBe(true);
      expect(mods.some(([k, n]) => !isBadMod(k, n)) || effects.some((e) => !isBadEffect(e)), `${r.id} : avantage`).toBe(true);
    }
  });
  it('variété : tous les déclencheurs servent, et le blindage est partout', () => {
    const used = new Set(relics.flatMap((r) => (r.hooks ?? []).map((h) => h.on)));
    const all: Trigger[] = [
      'combatStart', 'turnStart', 'turnEnd', 'combatWon', 'cardPlayed', 'pierce', 'ricochet', 'pierced', 'deflect', 'kill', 'tear',
      'hpLost', 'platingGained', 'exhausted', 'shuffled', 'potionUsed', 'crossfire', 'allyDown',
    ];
    expect(all.filter((t) => !used.has(t))).toEqual([]);
    const ballistic = /"on":"(pierce|ricochet|pierced|deflect|tear|crossfire)"|"op":"(tear|shot|armor)"|"id":"(visee|calibrage)"|"(pen|flankPen|pierceChance|incomingChance|bounces|bouncePen|tearOnRicochet|tearOnPierce|wear|armor)":/;
    expect(count(relics, (r) => ballistic.test(JSON.stringify(r)))).toBeGreaterThanOrEqual(35);
  });
  it('un tir croisé ou un effet d\'équipe est réservé à la coop', () => {
    for (const r of relics) {
      const team = (r.hooks ?? []).some((h) => h.on === 'crossfire' || h.on === 'allyDown' || h.do.some((e) => 'to' in e && (e.to === 'team' || e.to === 'allies')));
      expect(team, r.id).toBe(r.coopOnly === true);
    }
  });
});

describe('ravitaillements', () => {
  const asBody = (p: PotionDef): CardBody => ({ cost: 0, target: p.target, effects: p.effects });
  it('effets, cibles et références cohérents', () => {
    expect(potions.flatMap((p) => [...checkBody(asBody(p), p.id), ...checkRunEffects(p.anytime ?? [], p.id)])).toEqual([]);
    for (const p of potions) {
      expect(p.effects.length, p.id).toBeGreaterThan(0);
      expect(usesTarget(p.effects), p.id).toBe(p.target !== 'none');
    }
  });
  it('un soin utilisable hors combat rend autant qu\'en combat', () => {
    const healing = potions.filter((p) => p.effects.some((e) => e.op === 'heal'));
    expect(healing.length).toBeGreaterThan(0);
    for (const p of healing) {
      const inCombat = p.effects.flatMap((e) => (e.op === 'heal' ? [e.n] : []));
      expect((p.anytime ?? []).flatMap((e) => (e.op === 'heal' ? [e.n] : [])), p.id).toEqual(inCombat);
    }
  });
});
