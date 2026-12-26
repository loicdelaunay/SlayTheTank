import { describe, expect, it } from 'vitest';
import type { ActMap, MapNode, NodeKind } from '../src/types.ts';
import { BOSS_FLOOR, generateMap, reachable } from '../src/map.ts';
import { MAP } from '../src/run-balance.ts';

const SEEDS = 500;
const make = (seed: number, difficulty = 0, act: 1 | 2 | 3 = 1): ActMap =>
  generateMap({ seed: `carte-${seed}`, rng: {} }, act, difficulty, 'boss-test');
const at = (map: ActMap, id: string): MapNode => map.nodes.find((n) => n.id === id)!;
const noRepeat: NodeKind[] = ['elite', 'shop', 'rest'];

describe('carte à embranchements', () => {
  it(`respecte toutes les contraintes sur ${SEEDS} graines`, () => {
    for (let seed = 0; seed < SEEDS; seed++) {
      const map = make(seed, seed % 2);
      const starts = reachable(map, null);
      expect(starts.length, `départs, graine ${seed}`).toBeGreaterThanOrEqual(2);
      expect(new Set(map.nodes.map((n) => n.id)).size).toBe(map.nodes.length);
      const bosses = map.nodes.filter((n) => n.kind === 'boss');
      expect(bosses.map((n) => n.floor)).toEqual([BOSS_FLOOR]);

      const parents = new Map<string, number>();
      for (const n of map.nodes) {
        expect(n.col).toBeGreaterThanOrEqual(0);
        expect(n.col).toBeLessThan(MAP.cols);
        if (n.floor === 1) expect(n.kind).toBe('combat');
        if (n.floor === MAP.treasureFloor) expect(n.kind).toBe('treasure');
        else expect(n.kind).not.toBe('treasure');
        if (n.floor === MAP.restFloor) expect(n.kind).toBe('rest');
        if (n.floor === MAP.restFloor - 1) expect(n.kind).not.toBe('rest');
        if (n.floor < 6) expect(['elite', 'rest']).not.toContain(n.kind);
        if (n.kind !== 'boss') expect(n.next.length, `cul-de-sac ${n.id}`).toBeGreaterThan(0);
        for (const id of n.next) {
          const to = at(map, id);
          expect(to.floor).toBe(n.floor + 1);
          if (to.kind !== 'boss') expect(Math.abs(to.col - n.col)).toBeLessThanOrEqual(1);
          if (noRepeat.includes(n.kind)) expect(to.kind, `${n.kind} à la suite, graine ${seed}`).not.toBe(n.kind);
          parents.set(id, (parents.get(id) ?? 0) + 1);
          // Pas de croisement : une diagonale n'en coupe jamais une autre.
          if (to.kind !== 'boss') {
            for (const other of map.nodes.filter((o) => o.floor === n.floor && o.col > n.col)) {
              for (const oid of other.next) expect(at(map, oid).col, `croisement, graine ${seed}`).toBeGreaterThanOrEqual(to.col);
            }
          }
        }
      }
      for (const n of map.nodes) if (n.floor > 1) expect(parents.get(n.id) ?? 0, `salle inaccessible ${n.id}`).toBeGreaterThan(0);
      for (let floor = 1; floor <= MAP.floors; floor++) {
        const count = map.nodes.filter((n) => n.floor === floor).length;
        expect(count).toBeGreaterThan(0);
        expect(count).toBeLessThanOrEqual(MAP.paths);
      }
    }
  });

  const shares = (difficulty: number): Record<string, number> => {
    const seen: Record<string, number> = {};
    let total = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      for (const n of make(seed, difficulty).nodes) {
        if ([1, MAP.treasureFloor, MAP.restFloor, BOSS_FLOOR].includes(n.floor)) continue;
        seen[n.kind] = (seen[n.kind] ?? 0) + 1;
        total++;
      }
    }
    return Object.fromEntries(Object.entries(seen).map(([k, n]) => [k, (100 * n) / total]));
  };
  it('approche la répartition visée', () => {
    const got = shares(0);
    for (const [kind, share] of Object.entries({ combat: 45, event: 22, elite: 12, rest: 14, shop: 7 })) {
      expect(Math.abs((got[kind] ?? 0) - share), `${kind} : ${got[kind]?.toFixed(1)} %`).toBeLessThan(1.5);
    }
  });
  it('compte plus d\'élites à partir de la difficulté 1', () => {
    expect(shares(1).elite! / shares(0).elite!).toBeGreaterThan(1.45);
  });

  it('ne dépend que de la graine', () => {
    expect(make(7)).toEqual(make(7));
    expect(make(7)).not.toEqual(make(8));
  });
  it('donne les salles atteignables', () => {
    const map = make(1);
    const start = reachable(map, null)[0]!;
    expect(reachable(map, start.id).map((n) => n.id).sort()).toEqual([...start.next].sort());
    expect(reachable(map, 'nulle-part')).toEqual([]);
  });
});
