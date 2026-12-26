/** Carte à embranchements d'un acte (SPEC § 4) : 6 chemins sans croisement sur 7 colonnes, puis le boss. */
import type { ActMap, MapNode, NodeKind } from './types.ts';
import { eliteWeight } from './difficulty.ts';
import { MAP } from './run-balance.ts';
import { int, pick, shuffle } from './rng.ts';
import type { RngHolder } from './rng.ts';

export const nodeId = (act: number, floor: number, col: number): string => `${act}-${floor}-${col}`;
export const BOSS_FLOOR = MAP.floors + 1;

/** Tire les chemins : pour chaque salle (étage, colonne), les colonnes atteignables à l'étage suivant. */
function drawPaths(rng: RngHolder): Map<number, Set<number>>[] {
  const links: Map<number, Set<number>>[] = Array.from({ length: MAP.floors + 1 }, () => new Map());
  const at = (floor: number, col: number): Set<number> => {
    const row = links[floor]!;
    let set = row.get(col);
    if (!set) row.set(col, (set = new Set()));
    return set;
  };
  let firstStart = -1;
  for (let p = 0; p < MAP.paths; p++) {
    let col = int(rng, 'map', 0, MAP.cols - 1);
    if (p === 0) firstStart = col;
    // Le deuxième chemin part toujours d'ailleurs : au moins deux départs.
    else if (p === 1 && col === firstStart) col = (col + int(rng, 'map', 1, MAP.cols - 1)) % MAP.cols;
    at(1, col);
    for (let floor = 1; floor < MAP.floors; floor++) {
      const row = links[floor]!;
      const options = [col - 1, col, col + 1].filter((to) => {
        if (to < 0 || to >= MAP.cols) return false;
        return to === col || !row.get(to)?.has(col); // la diagonale inverse croiserait
      });
      const to = pick(rng, 'map', options)!;
      at(floor, col).add(to);
      at(floor + 1, to);
      col = to;
    }
  }
  return links;
}

function assignKinds(rng: RngHolder, nodes: MapNode[], difficulty: number): void {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parents = new Map<string, MapNode[]>(nodes.map((n) => [n.id, []]));
  for (const n of nodes) for (const id of n.next) parents.get(id)?.push(n);
  const free = nodes.filter((n) => n.floor > 1 && n.floor < MAP.restFloor && n.floor !== MAP.treasureFloor);
  const open = new Set(free);

  const allowed = (n: MapNode, kind: NodeKind): boolean => {
    if (kind === 'elite' && n.floor < MAP.firstEliteFloor) return false;
    if (kind === 'rest' && n.floor < MAP.firstRestFloor) return false;
    if (kind === 'event') return true;
    const around = [...parents.get(n.id)!, ...n.next.map((id) => byId.get(id)!)];
    return around.every((o) => o.kind !== kind);
  };
  /** Deux branches d'une même fourche se valent moins si elles mènent au même genre de salle. */
  const fresh = (n: MapNode, kind: NodeKind): boolean =>
    parents.get(n.id)!.every((p) => p.next.every((id) => id === n.id || byId.get(id)!.kind !== kind));

  const place = (kind: NodeKind, share: number): void => {
    let left = Math.round((free.length * share) / 100);
    const order = shuffle(rng, 'map', free);
    for (const strict of [true, false]) {
      for (const n of order) {
        if (left <= 0) return;
        if (!open.has(n) || !allowed(n, kind) || (strict && !fresh(n, kind))) continue;
        n.kind = kind;
        open.delete(n);
        left--;
      }
    }
  };
  // Du plus contraint au plus libre ; les salles restantes sont des combats.
  place('rest', MAP.share.rest);
  place('elite', MAP.share.elite * eliteWeight(difficulty));
  place('shop', MAP.share.shop);
  place('event', MAP.share.event);
}

export function generateMap(rng: RngHolder, act: ActMap['act'], difficulty: number, bossEncounter: string): ActMap {
  const links = drawPaths(rng);
  const boss: MapNode = { id: nodeId(act, BOSS_FLOOR, (MAP.cols - 1) / 2), floor: BOSS_FLOOR, col: (MAP.cols - 1) / 2, kind: 'boss', next: [] };
  const nodes: MapNode[] = [];
  for (let floor = 1; floor <= MAP.floors; floor++) {
    for (const [col, next] of [...links[floor]!].sort((a, b) => a[0] - b[0])) {
      nodes.push({
        id: nodeId(act, floor, col),
        floor,
        col,
        kind: floor === MAP.treasureFloor ? 'treasure' : floor === MAP.restFloor ? 'rest' : 'combat',
        next: floor === MAP.floors ? [boss.id] : [...next].sort((a, b) => a - b).map((c) => nodeId(act, floor + 1, c)),
      });
    }
  }
  nodes.push(boss);
  assignKinds(rng, nodes, difficulty);
  return { act, nodes, bossEncounter };
}

/** Salles où l'équipe peut aller depuis sa position. */
export function reachable(map: ActMap, from: string | null): MapNode[] {
  if (from === null) return map.nodes.filter((n) => n.floor === 1);
  const here = map.nodes.find((n) => n.id === from);
  return here ? map.nodes.filter((n) => here.next.includes(n.id)) : [];
}
