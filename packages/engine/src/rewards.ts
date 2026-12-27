/** Tirages de butin : cartes, artefacts, ravitaillements. Rien n'est donné ici, tout est seulement tiré. */
import { leaningOf } from './content/styles.ts';
import type { CardDef, CardPool, CardType, PlayerRun, RelicDef, RelicInst, RelicRarity, Reward, RunState } from './types.ts';
import { CARDS, POTIONS, RELICS, relicDef, tankDef } from './registry.ts';
import { chance, float, int, pick, shuffle } from './rng.ts';
import { CARD_ODDS, POTION_DROP, POTION_ODDS, RARE_PITY, RELIC_ODDS, REWARD } from './run-balance.ts';
import type { DropRarity, RarityOdds } from './run-balance.ts';

/** Modificateurs qui agissent hors combat. */
export type RunMod =
  | 'potionSlots' | 'shopPct' | 'rewardCards' | 'restHealPct' | 'scrapPct' | 'combatHeal' | 'upgradedRewardsPct' | 'noRestHeal' | 'noScrap';

/** Total d'un modificateur : tank et artefacts. */
export function runMod(p: PlayerRun, key: RunMod): number {
  let n = tankDef(p.tank).mods[key] ?? 0;
  for (const r of p.relics) n += relicDef(r.id).mods?.[key] ?? 0;
  return n;
}

// ─── Flux et compteurs par joueur ─────────────────────────────────────────────────────────────────
// Chaque joueur tire dans ses propres flux : l'ordre d'arrivée des clics en coop ne change pas les butins.
// Les compteurs de compensation sont rangés dans `state.rng`, qui n'est jamais envoyé aux clients.
const seatOf = (s: RunState, p: PlayerRun): number => s.players.indexOf(p);
export const stream = (s: RunState, p: PlayerRun, name: 'reward' | 'shop' | 'event' | 'misc'): string => `${name}:${seatOf(s, p)}`;

type Tally = 'rarePity' | 'potionDrop';
const TALLY_START: Record<Tally, number> = { rarePity: RARE_PITY.start, potionDrop: POTION_DROP.start };
const tally = (s: RunState, p: PlayerRun, name: Tally): number => s.rng[`${name}:${seatOf(s, p)}`] ?? TALLY_START[name];
const setTally = (s: RunState, p: PlayerRun, name: Tally, n: number): void => { s.rng[`${name}:${seatOf(s, p)}`] = n; };

/** Un joueur quitte la partie : les suivants gardent leurs flux et leurs compteurs en se décalant d'une place. */
export function dropSeat(s: RunState, seat: number): void {
  const moved: Record<string, number> = {};
  for (const [key, value] of Object.entries(s.rng)) {
    const m = /^(.*):(\d+)$/.exec(key);
    const at = m ? Number(m[2]) : -1;
    if (!m || at < seat) moved[key] = value;
    else if (at > seat) moved[`${m[1]}:${at - 1}`] = value;
  }
  s.rng = moved;
  s.relicPool.splice(seat, 1);
}

function rollRarity(s: RunState, flow: string, odds: RarityOdds, rareBonus = 0): DropRarity {
  const rare = Math.max(0, odds.rare + rareBonus);
  const r = float(s, flow) * 100;
  if (r < rare) return 'rare';
  return r < rare + odds.uncommon ? 'uncommon' : 'common';
}
/** Raretés à essayer si le paquet n'a plus rien dans celle qui est tirée. */
const NEAR: Record<DropRarity, readonly DropRarity[]> = {
  common: ['common', 'uncommon', 'rare'],
  uncommon: ['uncommon', 'common', 'rare'],
  rare: ['rare', 'uncommon', 'common'],
};
export const isDrop = (r: string): r is DropRarity => r === 'common' || r === 'uncommon' || r === 'rare';

// ─── Cartes ───────────────────────────────────────────────────────────────────────────────────────
export interface CardRoll {
  pool?: CardPool;
  type?: CardType;
  rarity?: DropRarity;
  odds?: RarityOdds;
  /** Compte dans la compensation des rares (butins, pas marchand). */
  pity?: boolean;
  exclude?: readonly string[];
  flow?: 'reward' | 'shop' | 'event' | 'misc';
}
export const cardPool = (s: RunState, pool: CardPool): CardDef[] =>
  Object.values(CARDS).filter((c) => c.pool === pool && (!c.coopOnly || s.players.length > 1));

/** Tire une carte, ou undefined si le paquet est vide. */
export function rollCard(s: RunState, p: PlayerRun, o: CardRoll = {}): string | undefined {
  const flow = stream(s, p, o.flow ?? 'reward');
  const all = cardPool(s, o.pool ?? p.tank).filter((c) => !o.exclude?.includes(c.id) && !p.locked?.includes(c.id) && (!o.type || c.type === o.type));
  const leaning = leaningOf(p.deck);
  const pity = tally(s, p, 'rarePity');
  const rarity = o.rarity ?? rollRarity(s, flow, o.odds ?? CARD_ODDS.combat, o.pity ? pity : 0);
  if (o.pity) setTally(s, p, 'rarePity', rarity === 'rare' ? RARE_PITY.start : rarity === 'common' ? Math.min(RARE_PITY.max, pity + RARE_PITY.step) : pity);
  for (const near of NEAR[rarity]) {
    const fits = all.filter((c) => c.rarity === near);
    // Une carte du style vers lequel penche le deck sort deux fois plus souvent.
    const found = pick(s, flow, leaning ? [...fits, ...fits.filter((c) => leaning.cards.includes(c.id))] : fits);
    if (found) return found.id;
  }
  return undefined;
}

/** `n` cartes différentes. */
export function rollCards(s: RunState, p: PlayerRun, n: number, o: CardRoll = {}): string[] {
  const ids: string[] = [];
  for (let k = 0; k < n; k++) {
    const id = rollCard(s, p, { ...o, exclude: [...(o.exclude ?? []), ...ids] });
    if (id) ids.push(id);
  }
  return ids;
}

/** Carte déjà peinte ? Selon les artefacts, et seulement si elle peut l'être. */
export function rollUpgraded(s: RunState, p: PlayerRun, id: string, flow: 'reward' | 'shop' = 'reward'): boolean {
  const pct = runMod(p, 'upgradedRewardsPct');
  return pct > 0 && chance(s, stream(s, p, flow), pct) && CARDS[id]?.up !== undefined;
}

// ─── Artefacts ────────────────────────────────────────────────────────────────────────────────────
const relicFits = (s: { players: { length: number } }, p: { tank: string; relics: RelicInst[]; locked?: string[] }, r: RelicDef): boolean =>
  !p.locked?.includes(r.id) && (!r.tank || r.tank === p.tank) && (!r.coopOnly || s.players.length > 1) && !p.relics.some((own) => own.id === r.id);

/** Réserve d'un joueur : tous les artefacts qu'il peut trouver, dans un ordre fixé dès le départ. */
export const buildRelicPool = (s: RunState, p: PlayerRun): string[] =>
  shuffle(s, stream(s, p, 'reward'), Object.values(RELICS).filter((r) => r.rarity !== 'starter' && r.rarity !== 'event' && r.rarity !== 'gun' && relicFits(s, p, r))).map((r) => r.id);

const RELIC_FALLBACK: Record<RelicRarity, readonly RelicRarity[]> = {
  starter: [],
  common: ['common', 'uncommon', 'rare', 'shop'],
  uncommon: ['uncommon', 'rare', 'common', 'shop'],
  rare: ['rare', 'uncommon', 'common', 'shop'],
  shop: ['shop', 'uncommon', 'common', 'rare'],
  boss: ['boss', 'rare', 'uncommon', 'common'],
  event: ['event', 'uncommon', 'common', 'rare', 'shop'],
  gun: [],
};

/** Sort un artefact de la réserve du joueur (il n'y reviendra pas). Sans rareté : tirage pondéré. */
export function drawRelic(s: RunState, p: PlayerRun, rarity?: RelicRarity): string | undefined {
  const flow = stream(s, p, 'reward');
  const pool = s.relicPool[seatOf(s, p)] ?? [];
  for (const near of RELIC_FALLBACK[rarity ?? rollRarity(s, flow, RELIC_ODDS)]) {
    if (near === 'event') {
      const found = pick(s, flow, Object.values(RELICS).filter((r) => r.rarity === 'event' && relicFits(s, p, r)));
      if (found) return found.id;
      continue;
    }
    const at = pool.findIndex((id) => { const r = relicDef(id); return r.rarity === near && relicFits(s, p, r); });
    if (at >= 0) return pool.splice(at, 1)[0];
  }
  return undefined;
}

// ─── Ravitaillements ──────────────────────────────────────────────────────────────────────────────
export function rollPotion(s: RunState, p: PlayerRun, flow: 'reward' | 'shop' | 'event', exclude: readonly string[] = []): string | undefined {
  const name = stream(s, p, flow);
  const all = Object.values(POTIONS).filter((d) => !exclude.includes(d.id));
  for (const near of NEAR[rollRarity(s, name, POTION_ODDS)]) {
    const found = pick(s, name, all.filter((d) => d.rarity === near));
    if (found) return found.id;
  }
  return undefined;
}

// ─── Butins de salle ──────────────────────────────────────────────────────────────────────────────
function scrapReward(s: RunState, p: PlayerRun, range: readonly [number, number]): Reward[] {
  const n = int(s, stream(s, p, 'reward'), range[0], range[1]);
  return runMod(p, 'noScrap') ? [] : [{ kind: 'scrap', n }];
}
function relicReward(s: RunState, p: PlayerRun): Reward {
  const id = drawRelic(s, p);
  return id ? { kind: 'relic', ids: [id] } : { kind: 'scrap', n: REWARD.scrapInsteadOfRelic };
}
function potionReward(s: RunState, p: PlayerRun): Reward[] {
  const pct = tally(s, p, 'potionDrop');
  const drops = chance(s, stream(s, p, 'reward'), pct);
  setTally(s, p, 'potionDrop', pct + (drops ? -POTION_DROP.step : POTION_DROP.step));
  const id = drops ? rollPotion(s, p, 'reward') : undefined;
  return id ? [{ kind: 'potion', ids: [id] }] : [];
}

export function combatRewards(s: RunState, p: PlayerRun, kind: 'combat' | 'elite' | 'boss'): Reward[] {
  const out = scrapReward(s, p, REWARD.scrap[kind]);
  if (kind === 'elite') out.push(relicReward(s, p));
  if (kind === 'boss') {
    const ids: string[] = [];
    for (let k = 0; k < REWARD.bossRelics; k++) {
      const id = drawRelic(s, p, 'boss');
      if (id) ids.push(id);
    }
    if (ids.length) out.push({ kind: 'bossRelic', ids });
    const guns = shuffle(s, stream(s, p, 'reward'), Object.values(RELICS).filter((r) => r.rarity === 'gun' && relicFits(s, p, r))).slice(0, REWARD.guns).map((r) => r.id);
    if (guns.length) out.push({ kind: 'gun', ids: guns });
  }
  out.push(...potionReward(s, p));
  const ids = rollCards(s, p, Math.max(1, REWARD.cards + runMod(p, 'rewardCards')), { odds: CARD_ODDS[kind], pity: kind !== 'boss' });
  if (ids.length) out.push({ kind: 'card', ids, upgraded: ids.map((id) => rollUpgraded(s, p, id)) });
  return out;
}

export const treasureRewards = (s: RunState, p: PlayerRun): Reward[] => [...scrapReward(s, p, REWARD.scrap.treasure), relicReward(s, p)];
