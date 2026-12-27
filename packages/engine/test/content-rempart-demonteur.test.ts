/** Contrôle des 80 cartes Rempart et Démonteur : quotas (SPEC § 5), textes, références et cohérence des effets. */
import { describe, expect, it } from 'vitest';
import demonteur from '../src/content/cards-demonteur.ts';
import neutral from '../src/content/cards-neutral.ts';
import rempart from '../src/content/cards-rempart.ts';
import { STATUS_IDS, isDebuff } from '../src/statuses.ts';
import type { CardBody, CardDef, Cond, Counter, Effect, Hook, Rarity, StatusId, Trigger, Val } from '../src/types.ts';

const PACKS = [['rempart', rempart], ['demonteur', demonteur]] as const;
const ALL: CardDef[] = [...rempart, ...demonteur];
const KNOWN_IDS = new Set([...ALL, ...neutral].map((c) => c.id));

/** Déclencheurs qui fournissent une unité à `to: 'target'` (types.ts, Trigger). */
const TARGETED: Trigger[] = ['pierce', 'ricochet', 'pierced', 'deflect'];
const X_TRIGGERS: Trigger[] = ['tear', 'hpLost'];
/** Opérations qui relanceraient le déclencheur à l'intérieur de son propre hook. */
const LOOPS: Partial<Record<Trigger, Effect['op'][]>> = {
  tear: ['tear', 'shot'], pierce: ['shot'], ricochet: ['shot'], platingGained: ['plating'],
  exhausted: ['handPick'], hpLost: ['loseHp'],
};

interface Ctx { hook?: Hook; x: boolean; inShot: boolean }
interface Seen { effect: Effect; ctx: Ctx }

/** Parcourt tous les effets, sous-effets et hooks d'un corps de carte. */
function walk(effects: Effect[], ctx: Ctx, out: Seen[] = []): Seen[] {
  for (const effect of effects) {
    out.push({ effect, ctx });
    switch (effect.op) {
      case 'shot':
        for (const sub of [effect.onPierce, effect.onRicochet, effect.onKill]) if (sub) walk(sub, { ...ctx, inShot: true }, out);
        break;
      case 'if': case 'spendParts':
        walk(effect.then, ctx, out);
        if (effect.else) walk(effect.else, ctx, out);
        break;
      case 'spendAllParts': walk(effect.then, { ...ctx, x: true }, out); break;
      case 'repeat': walk(effect.do, ctx, out); break;
      case 'power': walkHook(effect.hook, out); break;
      default: break;
    }
  }
  return out;
}
function walkHook(hook: Hook, out: Seen[]): Seen[] {
  return walk(hook.do, { hook, x: X_TRIGGERS.includes(hook.on), inShot: false }, out);
}
function seen(body: CardBody): Seen[] {
  const out = walk(body.effects, { x: body.cost === 'X', inShot: false });
  for (const hook of body.inHand ?? []) walkHook(hook, out);
  return out;
}
const painted = (c: CardDef): CardDef => ({ ...c, ...c.up });
/** Chaque carte dans ses deux états, grise et peinte. */
const BODIES: [string, CardDef][] = ALL.flatMap((c): [string, CardDef][] => [[c.id, c], [`${c.id}+`, painted(c)]]);
const each = (check: (label: string, body: CardDef, effects: Seen[]) => void): void => {
  for (const [label, body] of BODIES) check(label, body, seen(body));
};

/** Toutes les valeurs numériques d'un effet, hors sous-effets. */
function vals(e: Effect): Val[] {
  if (e.op === 'shot') return [e.dmg, e.pen, ...(e.hits === undefined ? [] : [e.hits])];
  return 'n' in e && e.n !== undefined ? [e.n] : [];
}
function condCounters(c: Cond): Counter[] {
  if (c.k === 'counter') return [c.of];
  if (c.k === 'not') return condCounters(c.c);
  return c.k === 'all' || c.k === 'any' ? c.cs.flatMap(condCounters) : [];
}
function condKinds(c: Cond): Cond['k'][] {
  if (c.k === 'not') return [c.k, ...condKinds(c.c)];
  return c.k === 'all' || c.k === 'any' ? [c.k, ...c.cs.flatMap(condKinds)] : [c.k];
}
const conds = (s: Seen[]): Cond[] => s.flatMap(({ effect, ctx }) => [
  ...(effect.op === 'if' ? [effect.c] : []), ...(ctx.hook?.if ? [ctx.hook.if] : []),
]);
const counters = (s: Seen[]): Counter[] => [
  ...s.flatMap(({ effect }) => vals(effect).flatMap((v) => (typeof v === 'number' ? [] : [v.of]))),
  ...conds(s).flatMap(condCounters),
];
const usesTarget = (e: Effect): boolean => (e.op === 'shot' ? (e.to ?? 'target') === 'target' : 'to' in e && e.to === 'target');

describe.each(PACKS)('paquet %s', (tank, pack) => {
  it('respecte les quotas : 4 de départ, 16 communes, 12 peu communes, 8 rares', () => {
    const count = (r: Rarity): number => pack.filter((c) => c.rarity === r).length;
    expect({ starter: count('starter'), common: count('common'), uncommon: count('uncommon'), rare: count('rare') })
      .toEqual({ starter: 4, common: 16, uncommon: 12, rare: 8 });
    expect(pack).toHaveLength(40);
  });

  it('contient les quatre cartes de départ attendues, aux valeurs de référence', () => {
    expect(pack.filter((c) => c.rarity === 'starter').map((c) => c.id).sort())
      .toEqual([`${tank}-renfort`, `${tank}-special-1`, `${tank}-special-2`, `${tank}-tir`]);
    expect(pack.find((c) => c.id === `${tank}-tir`)).toMatchObject({ cost: 1, type: 'shot', effects: [{ op: 'shot', dmg: 9, pen: 100 }] });
    expect(pack.find((c) => c.id === `${tank}-renfort`)).toMatchObject({ cost: 1, type: 'maneuver', effects: [{ op: 'plating', n: 5, to: 'self' }] });
  });

  it('range chaque carte dans le bon paquet, avec un id préfixé', () => {
    for (const c of pack) {
      expect(c.pool, c.id).toBe(tank);
      expect(c.id).toMatch(new RegExp(`^${tank}(-[a-z0-9]+)+$`));
      expect(['shot', 'maneuver', 'system'], c.id).toContain(c.type);
      expect(c.coopOnly, `${c.id} doit servir en solo`).toBeUndefined();
    }
  });

  it('mélange les types et les coûts à chaque rareté', () => {
    for (const rarity of ['common', 'uncommon', 'rare'] as const) {
      const types = new Set(pack.filter((c) => c.rarity === rarity).map((c) => c.type));
      expect(types.size, rarity).toBeGreaterThanOrEqual(2);
    }
    const count = (t: CardDef['type']): number => pack.filter((c) => c.type === t).length;
    expect(count('shot')).toBeGreaterThanOrEqual(12);
    expect(count('maneuver')).toBeGreaterThanOrEqual(12);
    expect(count('system')).toBeGreaterThanOrEqual(6);
    expect(new Set(pack.map((c) => c.cost)).size).toBeGreaterThanOrEqual(3);
  });
});

describe('textes et illustrations', () => {
  it('a des ids et des noms uniques, neutres et pannes compris', () => {
    const cards = [...ALL, ...neutral];
    for (const key of [(c: CardDef) => c.id, (c: CardDef) => c.name.fr.toLowerCase(), (c: CardDef) => c.name.en.toLowerCase()]) {
      const values = cards.map(key);
      expect(values.filter((v, i) => values.indexOf(v) !== i)).toEqual([]);
    }
  });

  it('a des noms FR et EN de 24 caractères au plus, et une ambiance dans les deux langues', () => {
    for (const c of ALL) {
      for (const text of [c.name.fr, c.name.en]) {
        expect(text.trim(), c.id).toBe(text);
        expect(text.length, `${c.id} : ${text}`).toBeGreaterThan(2);
        expect(text.length, `${c.id} : ${text}`).toBeLessThanOrEqual(24);
      }
      if (!c.flavor) continue;
      for (const text of [c.flavor.fr, c.flavor.en]) {
        expect(text.trim(), c.id).toBe(text);
        expect(text.length, c.id).toBeGreaterThan(5);
        expect(text.length, c.id).toBeLessThanOrEqual(90);
      }
    }
  });

  it('décrit chaque illustration en 15 à 35 mots, sans sujet interdit ni doublon', () => {
    const banned = /\b(text|letters?|words?|logos?|flags?|cross(es)?|stars?|swastika|insignia|emblems?|numbers?|real)\b/i;
    for (const c of ALL) {
      const words = c.art.split(/\s+/).length;
      expect(words, `${c.id} : ${words} mots`).toBeGreaterThanOrEqual(15);
      expect(words, `${c.id} : ${words} mots`).toBeLessThanOrEqual(35);
      expect(c.art, c.id).not.toMatch(banned);
      expect(c.art, c.id).toMatch(/^[\x20-\x7e]+$/);
    }
    expect(new Set(ALL.map((c) => c.art)).size).toBe(ALL.length);
  });
});

describe('amélioration (carte peinte)', () => {
  it('change vraiment quelque chose, sans jamais coûter plus cher', () => {
    for (const c of ALL) {
      expect(c.up, c.id).toBeDefined();
      expect(painted(c), c.id).not.toEqual({ ...c });
      for (const [key, value] of Object.entries(c.up ?? {})) expect(value, `${c.id}.up.${key}`).not.toEqual(c[key as keyof CardBody]);
      if (typeof c.cost === 'number') expect(painted(c).cost, c.id).toBeLessThanOrEqual(c.cost);
      expect(painted(c).target, c.id).toBe(c.target);
    }
  });
});

describe('références et cohérence des effets', () => {
  it('ne cite que des cartes et des altérations qui existent', () => {
    each((label, _body, effects) => {
      for (const { effect } of effects) {
        if (effect.op === 'addCard') expect(KNOWN_IDS.has(effect.card), `${label} → ${effect.card}`).toBe(true);
        if (effect.op === 'status') expect(STATUS_IDS, label).toContain(effect.id);
      }
      for (const counter of counters(effects)) {
        const status = /^(?:self|target):(.+)$/.exec(counter)?.[1];
        if (status) expect(STATUS_IDS, `${label} → ${counter}`).toContain(status as StatusId);
      }
    });
  });

  it("n'utilise `target` que lorsqu'une cible existe, et utilise toujours la cible demandée", () => {
    each((label, body, effects) => {
      for (const { effect, ctx } of effects) {
        if (!usesTarget(effect)) continue;
        if (ctx.hook) expect(TARGETED, `${label}, hook ${ctx.hook.on}`).toContain(ctx.hook.on);
        else if (!ctx.inShot) expect(body.target, `${label}, ${effect.op}`).not.toBe('none');
        if (effect.op === 'shot' && !ctx.hook) expect(body.target, label).toBe('enemy');
      }
      if (body.target !== 'none') expect(effects.some((s) => !s.ctx.hook && usesTarget(s.effect)), label).toBe(true);
    });
  });

  it('lit la cible (compteurs et conditions) seulement avec une cible ennemie', () => {
    each((label, body, effects) => {
      const direct = effects.filter((s) => !s.ctx.hook);
      const readsTarget = counters(direct).some((c) => c.startsWith('target'))
        || conds(direct).flatMap(condKinds).some((k) => k === 'targetIntent' || k === 'targetTouchedByAlly');
      if (readsTarget) expect(body.target, label).toBe('enemy');
    });
  });

  it("n'emploie le compteur x que là où il est défini", () => {
    each((label, body, effects) => {
      for (const { effect, ctx } of effects) {
        if (vals(effect).some((v) => typeof v !== 'number' && v.of === 'x')) expect(ctx.x, label).toBe(true);
      }
      if (body.cost === 'X') expect(counters(effects), label).toContain('x');
    });
  });

  it('aide son camp et gêne les autres', () => {
    each((label, body, effects) => {
      for (const { effect, ctx } of effects) {
        if (!('to' in effect) || effect.to === undefined) continue;
        const hostile = effect.to === 'foes' || effect.to === 'randomFoe' || (effect.to === 'target' && (ctx.hook !== undefined || body.target === 'enemy'));
        if (effect.op === 'status') expect(isDebuff(effect.id), `${label} : ${effect.id} → ${effect.to}`).toBe(hostile);
        if (effect.op === 'plating' || effect.op === 'heal' || effect.op === 'cleanse') expect(hostile, label).toBe(false);
        if (effect.op === 'tear' || effect.op === 'damage' || effect.op === 'shot') expect(hostile, label).toBe(true);
      }
    });
  });

  it('accorde le type de la carte et ses effets', () => {
    each((label, body, effects) => {
      const ops = effects.filter((s) => !s.ctx.hook).map((s) => s.effect.op);
      if (body.type === 'shot') expect(ops, label).toContain('shot');
      if (body.type === 'maneuver') for (const op of ['shot', 'power', 'mod'] as const) expect(ops, label).not.toContain(op);
      if (body.type === 'system') {
        expect(ops.some((op) => op === 'power' || op === 'mod' || op === 'status' || op === 'turret'), label).toBe(true);
        expect(body.exhaust, `${label} : un Système quitte déjà le combat`).toBeUndefined();
      }
      expect(ops, label).not.toContain('summon');
      expect(ops, label).not.toContain('escape');
    });
  });

  it('donne au moins 1 aux bonus à durée que le joueur se pose (décomptés après avoir servi, voir content-global.test.ts)', () => {
    each((label, _body, effects) => {
      for (const { effect } of effects) {
        if (effect.op === 'status' && (effect.id === 'fumigene' || effect.id === 'blocage')) {
          expect(typeof effect.n === 'number' ? effect.n : (effect.n.base ?? 0), label).toBeGreaterThanOrEqual(1);
        }
      }
    });
  });

  it('ne crée ni boucle de déclencheurs, ni soin ou énergie à répétition', () => {
    each((label, body, effects) => {
      for (const { effect, ctx } of effects) {
        if (ctx.hook) expect(LOOPS[ctx.hook.on] ?? [], `${label}, hook ${ctx.hook.on}`).not.toContain(effect.op);
        if (ctx.hook || body.exhaust) continue;
        expect(effect.op, `${label} : un soin rejouable ferait traîner les combats`).not.toBe('heal');
        if (effect.op === 'status') expect(effect.id, label).not.toBe('reparation');
        // Rejouable, une carte qui rend de l'énergie bouclerait avec deux cartes de pioche dans un petit deck.
        expect(effect.op, label).not.toBe('energy');
      }
    });
  });
});

describe('identité des tanks', () => {
  const having = (pack: readonly CardDef[], test: (s: Seen, c: CardDef) => boolean): number =>
    pack.filter((c) => seen(c).some((s) => test(s, c))).length;
  const reads = (pack: readonly CardDef[], ...of: Counter[]): number => pack.filter((c) => counters(seen(c)).some((k) => of.includes(k))).length;

  it('Rempart : blindage, Renfort converti, postures, renvoi, escorte ; jamais de Pièces', () => {
    expect(having(rempart, (s) => s.effect.op === 'armor')).toBeGreaterThanOrEqual(8);
    expect(reads(rempart, 'armor', 'plating')).toBeGreaterThanOrEqual(6);
    expect(rempart.filter((c) => conds(seen(c)).some((k) => k.k === 'stance')).length).toBeGreaterThanOrEqual(2);
    expect(having(rempart, (s) => s.ctx.hook?.on === 'deflect' || (s.effect.op === 'status' && s.effect.id === 'reactif'))).toBeGreaterThanOrEqual(4);
    expect(reads(rempart, 'self:reactif')).toBeGreaterThanOrEqual(1);
    expect(having(rempart, (s, c) => c.target === 'ally' || ('to' in s.effect && s.effect.to === 'team'))).toBeGreaterThanOrEqual(4);
    expect(having(rempart, (s) => s.effect.op === 'parts' || s.effect.op === 'spendParts' || s.effect.op === 'spendAllParts')).toBe(0);
  });

  it('Démonteur : arrachage, Pièces, tourelles, Incendie, Pannes ; jamais de posture', () => {
    expect(having(demonteur, (s) => s.effect.op === 'tear' || s.ctx.hook?.on === 'tear'
      || (s.effect.op === 'shot' && (s.effect.mods?.tearOnPierce ?? s.effect.mods?.tearOnRicochet ?? 0) > 0))).toBeGreaterThanOrEqual(8);
    expect(having(demonteur, (s) => s.effect.op === 'parts')).toBeGreaterThanOrEqual(5);
    expect(having(demonteur, (s) => s.effect.op === 'spendParts' || s.effect.op === 'spendAllParts')).toBeGreaterThanOrEqual(8);
    expect(having(demonteur, (s) => s.effect.op.startsWith('turret'))).toBeGreaterThanOrEqual(8);
    expect(having(demonteur, (s) => s.effect.op === 'status' && s.effect.id === 'incendie')).toBeGreaterThanOrEqual(5);
    expect(having(demonteur, (s) => (s.effect.op === 'addCard' && s.effect.card.startsWith('malus-')) || s.ctx.hook?.on === 'exhausted'
      || (s.effect.op === 'handPick' && s.effect.action === 'exhaust'))).toBeGreaterThanOrEqual(2);
    expect(having(demonteur, (s) => s.effect.op === 'stance')).toBe(0);
  });
});
