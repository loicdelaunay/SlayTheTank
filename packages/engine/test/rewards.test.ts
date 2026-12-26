/** Butins et marchand : raretés, compensation, réserve d'artefacts, étalage, prix et achats. */
import { afterEach, describe, expect, it } from 'vitest';
import type { PlayerRun, RelicDef, RunState, ShopItem } from '../src/types.ts';
import { EngineError } from '../src/errors.ts';
import { cardDef, potionDef, registerForTest, RELICS, relicDef } from '../src/registry.ts';
import { combatRewards, drawRelic, rollCard, treasureRewards } from '../src/rewards.ts';
import { applyAction, createRun } from '../src/run.ts';
import { CARD_ODDS, SHOP } from '../src/run-balance.ts';
import { buildShop } from '../src/shop.ts';

const L = (t: string): { fr: string; en: string } => ({ fr: t, en: t });
const run = (seed: string | number, n = 1): RunState => createRun({
  seed: `butin-${seed}`, difficulty: 0, players: Array.from({ length: n }, (_, i) => ({ id: `j${i}`, name: 'J', tank: 'rempart' as const })),
}).state;
const first = (s: RunState): PlayerRun => s.players[0]!;
let undo: () => void = () => {};
afterEach(() => { undo(); undo = () => {}; });
const withRelic = (s: RunState, mods: RelicDef['mods'], id = 't-relique'): void => {
  undo();
  undo = registerForTest({ relics: [{ id, name: L(id), rarity: 'event', art: '', mods }] });
  first(s).relics.push({ id });
};
const code = (f: () => unknown): string => {
  try { f(); } catch (e) { if (e instanceof EngineError) return e.code; throw e; }
  return 'accepté';
};

describe('raretés', () => {
  it('suit les chances annoncées au marchand', () => {
    const s = run(1);
    const n: Record<string, number> = { common: 0, uncommon: 0, rare: 0 };
    for (let i = 0; i < 6000; i++) n[cardDef(rollCard(s, first(s), { odds: CARD_ODDS.shop })!).rarity]!++;
    expect(n.common! / 60).toBeCloseTo(54, -0.7);
    expect(n.uncommon! / 60).toBeCloseTo(37, -0.7);
    expect(n.rare! / 60).toBeCloseTo(9, -0.4);
  });
  it('compense les longues séries sans rare', () => {
    let longest = 0;
    let rares = 0;
    for (let seed = 0; seed < 60; seed++) {
      const s = run(seed);
      let dry = 0;
      for (let i = 0; i < 100; i++) {
        if (cardDef(rollCard(s, first(s), { pity: true })!).rarity === 'rare') { rares++; dry = 0; } else longest = Math.max(longest, ++dry);
      }
    }
    expect(rares / 60).toBeGreaterThan(4); // sans compensation : 3
    expect(rares / 60).toBeLessThan(10);
    expect(longest).toBeLessThan(75);
  });
});

describe('butins', () => {
  it('reste dans les fourchettes, avec environ 40 % de ravitaillements', () => {
    let potions = 0;
    const N = 60;
    for (let seed = 0; seed < N; seed++) {
      const s = run(seed);
      for (let k = 0; k < 10; k++) {
        const r = combatRewards(s, first(s), 'combat');
        const n = r.find((x) => x.kind === 'scrap')!.n!;
        expect(n).toBeGreaterThanOrEqual(10);
        expect(n).toBeLessThanOrEqual(20);
        if (r.some((x) => x.kind === 'potion')) potions++;
      }
      const chest = treasureRewards(s, first(s));
      expect(chest.map((x) => x.kind)).toEqual(['scrap', 'relic']);
      expect(chest[0]!.n).toBeGreaterThanOrEqual(20);
      expect(chest[0]!.n).toBeLessThanOrEqual(40);
    }
    expect(potions / (N * 10)).toBeGreaterThan(0.33);
    expect(potions / (N * 10)).toBeLessThan(0.55);
  });
  it('ne propose que ce que le tank et la taille de l\'équipe permettent, sans doublon', () => {
    for (const n of [1, 2]) {
      const s = run(3, n);
      const pool = s.relicPool[0]!;
      expect(new Set(pool).size).toBe(pool.length);
      for (const id of pool) {
        const def = relicDef(id);
        expect(['starter', 'event']).not.toContain(def.rarity);
        expect([undefined, 'rempart']).toContain(def.tank);
        if (n === 1) expect(def.coopOnly ?? false).toBe(false);
      }
      expect(pool.some((id) => RELICS[id]!.coopOnly)).toBe(n === 2);
    }
    const s = run(4, 2);
    expect(s.relicPool[0]).not.toEqual(s.relicPool[1]);
    const drawn: string[] = [];
    for (let id = drawRelic(s, first(s)); id; id = drawRelic(s, first(s))) drawn.push(id);
    expect(new Set(drawn).size).toBe(drawn.length);
    expect(treasureRewards(s, first(s)).map((x) => x.kind)).toEqual(['scrap', 'scrap']); // réserve vide : ferraille
  });
  it('peint les cartes proposées selon les artefacts', () => {
    const s = run(5);
    withRelic(s, { upgradedRewardsPct: 100 });
    const card = combatRewards(s, first(s), 'combat').find((r) => r.kind === 'card')!;
    expect(card.upgraded).toEqual(card.ids!.map((id) => cardDef(id).up !== undefined));
  });
});

describe('marchand', () => {
  const open = (seed: string | number, scrap = 999): RunState => {
    const s = run(seed);
    s.phase = 'shop';
    first(s).scrap = scrap;
    first(s).shop = buildShop(s, first(s));
    return s;
  };
  const shop = (s: RunState): ShopItem[] => first(s).shop!;
  const indexOf = (s: RunState, kind: ShopItem['kind']): number => shop(s).findIndex((i) => i.kind === kind && !i.sold);

  it('expose 5 cartes du tank, 2 neutres, 3 artefacts, 3 ravitaillements et le retrait', () => {
    for (let seed = 0; seed < 80; seed++) {
      const items = shop(open(seed));
      const cards = items.filter((i) => i.kind === 'card');
      expect(cards.map((i) => cardDef(i.id!).pool)).toEqual([...Array<string>(5).fill('rempart'), 'neutral', 'neutral']);
      expect(new Set(cards.map((i) => i.id)).size).toBe(7);
      expect(cards.filter((i) => i.sale)).toHaveLength(1);
      const relics = items.filter((i) => i.kind === 'relic');
      expect(relics).toHaveLength(3);
      expect(relicDef(relics[2]!.id!).rarity).toBe('shop');
      const potions = items.filter((i) => i.kind === 'potion');
      expect(new Set(potions.map((i) => i.id)).size).toBe(3);
      expect(items.at(-1)).toEqual({ kind: 'remove', price: 75 });
      for (const i of items) {
        const base = i.kind === 'card' ? SHOP.cardPrice[cardDef(i.id!).rarity as 'common'] * (i.sale ? 0.5 : 1)
          : i.kind === 'relic' ? SHOP.relicPrice[relicDef(i.id!).rarity] : i.kind === 'potion' ? SHOP.potionPrice[potionDef(i.id!).rarity] : 75;
        expect(Math.abs(i.price - base)).toBeLessThanOrEqual(base * 0.05 + 1);
      }
    }
  });
  it('encaisse, livre et marque vendu', () => {
    let s = open(1);
    const i = indexOf(s, 'card');
    const { id, price } = shop(s)[i]!;
    s = applyAction(s, 'j0', { t: 'buy', index: i }).state;
    expect(first(s).scrap).toBe(999 - price);
    expect(first(s).deck.at(-1)!.id).toBe(id);
    expect(code(() => applyAction(s, 'j0', { t: 'buy', index: i }))).toBe('already-done');
    expect(code(() => applyAction(open(1, 10), 'j0', { t: 'buy', index: i }))).toBe('not-enough-scrap');
    expect(code(() => applyAction(s, 'j0', { t: 'buy', index: 77 }))).toBe('bad-request');

    first(s).potions = ['a', 'b', 'c'];
    expect(code(() => applyAction(s, 'j0', { t: 'buy', index: indexOf(s, 'potion') }))).toBe('bad-request');
    first(s).potions = ['a', null, 'c'];
    const potion = shop(s)[indexOf(s, 'potion')]!.id;
    s = applyAction(s, 'j0', { t: 'buy', index: indexOf(s, 'potion') }).state;
    expect(first(s).potions).toEqual(['a', potion, 'c']);
  });
  it('retire une carte, plus cher la fois suivante, et rembourse un retrait annulé', () => {
    const s = applyAction(open(2), 'j0', { t: 'buy', index: 13 }).state;
    expect(first(s).scrap).toBe(924);
    const { id, options } = first(s).pending!;
    const cancelled = first(applyAction(s, 'j0', { t: 'choose', id, uids: [] }).state);
    expect(cancelled).toMatchObject({ scrap: 999, removals: 0 });
    expect(cancelled.shop![13]!.sold).toBeUndefined();
    const done = applyAction(s, 'j0', { t: 'choose', id, uids: [options[0]!.uid] }).state;
    expect(first(done)).toMatchObject({ scrap: 924, removals: 1 });
    expect(first(done).deck.some((c) => c.uid === options[0]!.uid)).toBe(false);
    expect(buildShop(done, first(done)).at(-1)!.price).toBe(100);
  });
  it('applique un rabais dès son achat', () => {
    const s = open(6);
    undo = registerForTest({ relics: [{ id: 't-rabais', name: L('r'), rarity: 'shop', art: '', mods: { shopPct: -50 } }] });
    const at = indexOf(s, 'relic');
    shop(s)[at] = { kind: 'relic', id: 't-rabais', price: 150 };
    const after = shop(applyAction(s, 'j0', { t: 'buy', index: at }).state);
    after.forEach((item, i) => { if (i !== at) expect(item.price).toBe(Math.round(shop(s)[i]!.price / 2)); });
  });
});
