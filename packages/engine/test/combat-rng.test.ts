/** Hasard déterministe et registre de contenu. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cardBody, CARDS, cardDef, isUpgradable, registerForTest } from '../src/registry.ts';
import { chance, float, int, next32, pick, shuffle, weighted } from '../src/rng.ts';
import { card } from './combat-lab.ts';

const dice = (seed = 'a') => ({ seed, rng: {} as Record<string, number> });

describe('rng', () => {
  it('même graine, même suite ; graines et flux différents, suites différentes', () => {
    const take = (seed: string, stream: string): number[] => { const d = dice(seed); return Array.from({ length: 8 }, () => next32(d, stream)); };
    expect(take('a', 'shot')).toEqual(take('a', 'shot'));
    expect(take('a', 'shot')).not.toEqual(take('b', 'shot'));
    expect(take('a', 'shot')).not.toEqual(take('a', 'ai'));
  });
  it('un flux n’en décale pas un autre, et reprend après sauvegarde', () => {
    const a = dice(); const b = dice();
    for (let i = 0; i < 50; i++) next32(a, 'ai');
    expect(next32(a, 'shot')).toBe(next32(b, 'shot'));
    const saved = JSON.parse(JSON.stringify(a)) as typeof a;
    expect(float(saved, 'shot')).toBe(float(a, 'shot'));
  });
  it('int couvre ses bornes, chance suit son pourcentage, weighted ses poids', () => {
    const d = dice();
    const seen = new Set(Array.from({ length: 300 }, () => int(d, 'x', 2, 5)));
    expect([...seen].sort()).toEqual([2, 3, 4, 5]);
    expect(int(d, 'x', 4, 4)).toBe(4);
    const N = 20_000;
    const rate = (f: () => boolean): number => Array.from({ length: N }, f).filter(Boolean).length / N;
    expect(rate(() => chance(d, 'x', 30))).toBeCloseTo(0.3, 1);
    expect(rate(() => chance(d, 'x', 0))).toBe(0);
    expect(rate(() => chance(d, 'x', 100))).toBe(1);
    expect(rate(() => weighted(d, 'x', [{ w: 1 }, { w: 3 }, { w: 0 }], (o) => o.w)!.w === 3)).toBeCloseTo(0.75, 1);
    expect(weighted(d, 'x', [{ w: 0 }], (o) => o.w)).toBeUndefined();
    expect(pick(d, 'x', [])).toBeUndefined();
  });
  it('shuffle rend une permutation sans toucher à l’original', () => {
    const list = Array.from({ length: 30 }, (_, i) => i);
    const mixed = shuffle(dice(), 'x', list);
    expect(mixed).not.toEqual(list);
    expect([...mixed].sort((a, b) => a - b)).toEqual(list);
    expect(list[0]).toBe(0);
  });
  it('le moteur ne lit ni l’horloge ni Math.random, et ne fait aucune E/S', () => {
    const root = new URL('../src/', import.meta.url);
    for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))) {
      const code = readFileSync(new URL(file, root), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect([file, /\bMath\.random\b|\bnew Date\b|\bDate\.now\b|\bperformance\.|from 'node:|\bprocess\.|\bfetch\(/.test(code)]).toEqual([file, false]);
    }
  });
});

describe('registre', () => {
  it('cardBody applique `up` par-dessus la base, sans la modifier', () => {
    const id = card([{ op: 'draw', n: 1 }], { cost: 2, up: { cost: 1 } });
    expect(cardBody({ id, up: false }).cost).toBe(2);
    expect(cardBody({ id, up: true })).toMatchObject({ cost: 1, effects: [{ op: 'draw', n: 1 }] });
    expect(isUpgradable({ id, up: false })).toBe(true);
    expect(isUpgradable({ id, up: true })).toBe(false);
    expect(isUpgradable({ id: card([]), up: false })).toBe(false);
  });
  it('registerForTest se défait ; un id inconnu est une erreur', () => {
    const base = cardDef(card([]));
    const undo = registerForTest({ cards: [{ ...base, id: 'ephemere' }, { ...base, art: 'autre' }] });
    expect(cardDef('ephemere').id).toBe('ephemere');
    expect(cardDef(base.id).art).toBe('autre');
    undo();
    expect(CARDS.ephemere).toBeUndefined();
    expect(cardDef(base.id)).toBe(base);
    expect(() => cardDef('ephemere')).toThrow('inconnu');
    expect(() => cardDef('toString')).toThrow('inconnu');
  });
});
