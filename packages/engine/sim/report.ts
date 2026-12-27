/** Statistiques tirées des parties jouées : victoires et intervalles, rencontres, cartes et artefacts. */
import { CARDS, RELICS } from '../src/registry.ts';
import type { GameRecord } from './game.ts';

export const round = (n: number, digits = 1): number => Number(n.toFixed(digits));
export const mean = (list: readonly number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
export const pct = (n: number, of: number): number => (of ? round((100 * n) / of) : 0);
export const countBy = (list: readonly string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const x of list) out[x] = (out[x] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]));
};
/** Intervalle de confiance à 95 % d'une proportion (Wilson), en %. */
export function wilson(hits: number, n: number): [number, number] {
  if (n === 0) return [0, 100];
  const z = 1.96;
  const p = hits / n;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const den = 1 + (z * z) / n;
  return [round((100 * (mid - half)) / den), round((100 * (mid + half)) / den)];
}
/** Durée d'un tour de jeu pour un humain. */
export const SECONDS_PER_TURN = 25;

export interface ItemStat {
  id: string; name: string; offered: number; pickPct: number; runs: number; winPct: number;
  /** Écart entre les victoires de ceux qui l'ont pris et celles des parties où il était proposé, à étage de choix comparable, en points. */
  edge: number; edgeError: number;
}
/** Paliers de comparaison : une carte prise tard accompagne forcément plus de victoires. */
const BANDS = 8;
const bandOf = (at: number): number => Math.min(BANDS - 1, Math.floor(at / 6));
/**
 * Pour chaque choix (carte ou artefact de boss), compare « pris » à « proposé mais laissé » dans le même palier d'étages.
 * C'est ce que l'on peut faire de plus honnête sans rejouer chaque partie : celui qui arrive tard a déjà survécu.
 */
export function itemStats(games: readonly GameRecord[], name: (id: string) => string | undefined): ItemStat[] {
  type Cell = { took: number; tookWon: number; left: number; leftWon: number };
  const cells = new Map<string, Cell[]>();
  for (const g of games) {
    const bag = new Map<string, number>();
    for (const t of g.taken) bag.set(`${t.id}|${t.at}`, (bag.get(`${t.id}|${t.at}`) ?? 0) + 1);
    for (const o of g.offered) {
      let row = cells.get(o.id);
      if (!row) cells.set(o.id, (row = Array.from({ length: BANDS }, () => ({ took: 0, tookWon: 0, left: 0, leftWon: 0 }))));
      const cell = row[bandOf(o.at)]!;
      const key = `${o.id}|${o.at}`;
      const n = bag.get(key) ?? 0;
      if (n > 0) { bag.set(key, n - 1); cell.took++; if (g.won) cell.tookWon++; } else { cell.left++; if (g.won) cell.leftWon++; }
    }
  }
  // Référence : victoires de TOUTES les parties où quelque chose a été proposé dans ce palier.
  const base = Array.from({ length: BANDS }, () => ({ n: 0, won: 0 }));
  for (const row of cells.values()) row.forEach((c, i) => { base[i]!.n += c.took + c.left; base[i]!.won += c.tookWon + c.leftWon; });
  const held = countBy(games.flatMap((g) => [...g.decks.flat(), ...g.relics.flat()]));
  const heldWon = countBy(games.filter((g) => g.won).flatMap((g) => [...g.decks.flat(), ...g.relics.flat()]));
  return [...new Set([...cells.keys(), ...Object.keys(held)])].flatMap((id) => {
    const label = name(id);
    if (label === undefined) return [];
    const row = cells.get(id) ?? [];
    let offered = 0;
    let took = 0;
    let expected = 0;
    let won = 0;
    let variance = 0;
    row.forEach((c, i) => {
      offered += c.took + c.left;
      took += c.took;
      won += c.tookWon;
      const p = base[i]!.n ? base[i]!.won / base[i]!.n : 0;
      expected += c.took * p;
      variance += c.took * p * (1 - p);
    });
    return [{
      id, name: label, offered, pickPct: pct(took, offered), runs: held[id] ?? 0, winPct: pct(heldWon[id] ?? 0, held[id] ?? 0),
      edge: took ? round((100 * (won - expected)) / took) : 0, edgeError: took ? round((196 * Math.sqrt(variance)) / took) : 0,
    }];
  }).sort((a, b) => b.edge - a.edge || b.runs - a.runs);
}
/** Artefacts trouvés (élites, trésors) : sans choix, donc comparables d'une partie à l'autre à nombre d'artefacts égal. */
export function relicStats(games: readonly GameRecord[]): ItemStat[] {
  const seats = games.flatMap((g) => g.relics.map((list) => ({ list, won: g.won })));
  const byCount = new Map<number, { n: number; won: number }>();
  for (const s of seats) { const k = Math.min(14, s.list.length); const c = byCount.get(k) ?? { n: 0, won: 0 }; c.n++; if (s.won) c.won++; byCount.set(k, c); }
  const out = new Map<string, { n: number; won: number; exp: number; v: number }>();
  for (const s of seats) {
    const c = byCount.get(Math.min(14, s.list.length))!;
    const p = c.won / c.n;
    for (const id of s.list) { const r = out.get(id) ?? { n: 0, won: 0, exp: 0, v: 0 }; r.n++; if (s.won) r.won++; r.exp += p; r.v += p * (1 - p); out.set(id, r); }
  }
  return [...out].map(([id, r]) => ({
    id, name: RELICS[id]?.name.fr ?? id, offered: r.n, pickPct: 100, runs: r.n, winPct: pct(r.won, r.n), edge: round((100 * (r.won - r.exp)) / r.n), edgeError: round((196 * Math.sqrt(r.v)) / r.n),
  })).sort((a, b) => b.edge - a.edge);
}

export function report(games: readonly GameRecord[]) {
  const lost = games.filter((g) => !g.won);
  const won = games.filter((g) => g.won);
  const fights = new Map<string, GameRecord['fights']>();
  for (const f of games.flatMap((g) => g.fights)) fights.set(f.encounter, [...(fights.get(f.encounter) ?? []), f]);
  const deaths = countBy(lost.map((g) => g.killedBy ?? 'inconnu'));
  const byAct = countBy(lost.map((g) => `${g.act}`));
  const turnsOf = (kind: string): number => round(mean(games.flatMap((g) => g.fights.filter((f) => f.kind === kind).map((f) => f.turns))));
  return {
    runs: games.length,
    wins: won.length,
    winPct: pct(won.length, games.length),
    ci: wilson(won.length, games.length),
    bossesBeaten: { act1: pct(games.filter((g) => g.act > 1).length, games.length), act2: pct(games.filter((g) => g.act > 2).length, games.length) },
    deathFloor: round(mean(lost.map((g) => g.totalFloors))),
    deathsByAct: byAct,
    actionsPerRun: Math.round(mean(games.map((g) => g.actions))),
    turns: { combat: turnsOf('combat'), elite: turnsOf('elite'), boss: turnsOf('boss') },
    /** Durée estimée d'une partie gagnée, en minutes, au rythme de SECONDS_PER_TURN par tour. */
    wonMinutes: round((mean(won.map((g) => g.turns)) * SECONDS_PER_TURN) / 60),
    wonTurns: round(mean(won.map((g) => g.turns))),
    deckSize: round(mean(won.map((g) => g.deckSize))),
    killedBy: deaths,
    encounters: [...fights].map(([id, list]) => ({
      id, kind: list[0]!.kind, act: list[0]!.act, fights: list.length, startPct: round(mean(list.map((f) => f.startPct))), lostPct: round(mean(list.map((f) => f.lostPct))),
      turns: round(mean(list.map((f) => f.turns))), long: Math.max(...list.map((f) => f.turns)), armorLeft: round(mean(list.map((f) => f.armorLeft))),
      deaths: deaths[id] ?? 0, actPct: pct(deaths[id] ?? 0, byAct[String(list[0]!.act)] ?? 0),
    })).sort((a, b) => a.id.localeCompare(b.id)),
    cards: itemStats(games, (id) => CARDS[id]?.name.fr),
    bossRelics: itemStats(games, (id) => (['boss', 'gun'].includes(RELICS[id]?.rarity ?? '') ? RELICS[id]!.name.fr : undefined)),
    relics: relicStats(games),
  };
}
export type Report = ReturnType<typeof report>;
