/** Marchand : étalage tiré pour chaque joueur, prix et achats (SPEC § 4). */
import type { PlayerRun, RunState, ShopItem } from './types.ts';
import { EngineError } from './errors.ts';
import { cardDef, potionDef, relicDef } from './registry.ts';
import { int } from './rng.ts';
import { CARD_ODDS, SHOP } from './run-balance.ts';
import { drawRelic, isDrop, rollCard, rollPotion, rollUpgraded, runMod, stream } from './rewards.ts';
import { askDeck, at, gainCard, gainPotion, gainRelic, newCard } from './rooms.ts';
import type { Ctx } from './rooms.ts';

const removalPrice = (p: PlayerRun): number => priced(p, SHOP.removal + SHOP.removalStep * p.removals);
const priced = (p: PlayerRun, base: number): number => Math.max(1, Math.round((base * Math.max(0, 100 + runMod(p, 'shopPct'))) / 100));

export function buildShop(s: RunState, p: PlayerRun): ShopItem[] {
  const flow = stream(s, p, 'shop');
  const jitter = (base: number): number => priced(p, (base * (100 + int(s, flow, -SHOP.jitterPct, SHOP.jitterPct))) / 100);
  const items: ShopItem[] = [];

  const shown: string[] = [];
  const card = (id: string | undefined): void => {
    if (!id) return;
    shown.push(id);
    const { rarity } = cardDef(id);
    const upgraded = rollUpgraded(s, p, id, 'shop');
    items.push({ kind: 'card', id, ...(upgraded ? { upgraded } : {}), price: jitter(SHOP.cardPrice[isDrop(rarity) ? rarity : 'common']) });
  };
  for (const type of SHOP.tankCards) {
    const base = { odds: CARD_ODDS.shop, exclude: shown, flow: 'shop' } as const;
    card(rollCard(s, p, { ...base, type }) ?? rollCard(s, p, base));
  }
  const sale = items[int(s, flow, 0, items.length - 1)];
  if (sale) {
    sale.sale = true;
    sale.price = Math.max(1, Math.round((sale.price * SHOP.salePct) / 100));
  }
  for (let k = 0; k < SHOP.neutralCards; k++) card(rollCard(s, p, { pool: 'neutral', odds: CARD_ODDS.shop, exclude: shown, flow: 'shop' }));

  for (let k = 0; k <= SHOP.relics; k++) {
    const id = drawRelic(s, p, k === SHOP.relics ? 'shop' : undefined);
    if (id) items.push({ kind: 'relic', id, price: jitter(SHOP.relicPrice[relicDef(id).rarity]) });
  }
  const potions: string[] = [];
  for (let k = 0; k < SHOP.potions; k++) {
    const id = rollPotion(s, p, 'shop', potions);
    if (!id) break;
    potions.push(id);
    items.push({ kind: 'potion', id, price: jitter(SHOP.potionPrice[potionDef(id).rarity]) });
  }
  items.push({ kind: 'remove', price: removalPrice(p) });
  return items;
}

/** Ce qui empêche l'achat, ou null. */
export function buyRefusal(p: PlayerRun, item: ShopItem): 'already-done' | 'not-enough-scrap' | 'bad-request' | null {
  if (item.sold) return 'already-done';
  if (p.scrap < item.price) return 'not-enough-scrap';
  if (item.kind === 'potion' && !p.potions.includes(null)) return 'bad-request';
  if (item.kind === 'remove' && p.deck.length === 0) return 'bad-request';
  return null;
}

export function buy(c: Ctx, index: number): void {
  const { s, p } = c;
  const item = at(p.shop, index);
  if (!item) throw new EngineError('bad-request');
  const refusal = buyRefusal(p, item);
  if (refusal) throw new EngineError(refusal);
  p.scrap -= item.price;
  item.sold = true;
  if (item.kind === 'remove') askDeck(c, 'remove', 1, { after: [], undo: { room: 'shop', index, paid: item.price } });
  else if (item.kind === 'card') gainCard(c, newCard(s, item.id!, item.upgraded));
  else if (item.kind === 'potion') gainPotion(p, item.id!);
  else gainRelic(c, item.id!);
}
