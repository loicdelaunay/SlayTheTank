/** Géométrie de la carte d'acte : verticale, départ en bas, boss en haut. Pure, testée. */
import type { MapNode } from '@angle-mort/engine';

export const FLOORS = 16, COLS = 7;
export interface MapPlan {
  /** Écart entre deux étages, hauteur et largeur du plateau, marge de part et d'autre des colonnes. */
  step: number; long: number; cross: number; pad: number;
  /** Diamètre d'une salle, et côté de la zone sensible au doigt. */
  node: number; hit: number;
  /** Place gardée sous le premier étage (le départ) et au-dessus du dernier (le boss). */
  foot: number; head: number;
}
export const MAX_BOARD = 940;

export function planMap(w: number): MapPlan {
  const cross = Math.min(MAX_BOARD, Math.max(280, w)), small = cross < 620;
  const step = small ? 84 : 92, foot = small ? 104 : 128, head = small ? 214 : 286;
  // Sur grand écran, les colonnes restent dans la bande calme du terrain, entre les maisons.
  const pad = small ? 32 : cross * 0.17, node = small ? 42 : 56;
  return { step, long: step * (FLOORS - 2) + foot + head, cross, pad, node, hit: Math.max(48, node), foot, head };
}

export interface Spot { x: number; y: number }
/** Place d'une salle. `jitter` (0 à 1023) la décale un peu, toujours pareil : un plan au cordeau ferait tableur. */
export function spotOf(n: Pick<MapNode, 'floor' | 'col' | 'kind'>, m: MapPlan, jitter: number): Spot {
  if (n.kind === 'boss') return { x: m.cross / 2, y: m.head * 0.44 };
  const gap = (m.cross - m.pad * 2) / (COLS - 1), room = Math.max(0, Math.min((gap - m.node) / 2 - 2, m.pad - m.node / 2 - 6));
  return { x: m.pad + gap * n.col + ((jitter % 32) / 31 - 0.5) * 2 * Math.min(room, 16), y: m.long - m.foot - (n.floor - 1) * m.step + (((jitter >> 5) % 32) / 31 - 0.5) * 20 };
}
export const startSpot = (m: MapPlan): Spot => ({ x: m.cross / 2, y: m.long - 34 });

/** Route d'une salle à la suivante : une courbe qui part et arrive à la verticale. */
export const roadPath = (a: Spot, b: Spot): string => { const my = (a.y + b.y) / 2; return `M${a.x.toFixed(1)} ${a.y.toFixed(1)}C${a.x.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${my.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`; };
/** Point de cette route, de 0 (départ) à 1 (arrivée). */
export function onRoad(a: Spot, b: Spot, t: number): Spot {
  const u = 1 - t, my = (a.y + b.y) / 2;
  return { x: a.x * (u ** 3 + 3 * u * u * t) + b.x * (3 * u * t * t + t ** 3), y: u ** 3 * a.y + 3 * u * u * t * my + 3 * u * t * t * my + t ** 3 * b.y };
}

/** Salles où la route peut encore mener depuis `from`, compris celle-ci. Sans position, toutes. */
export function ahead(nodes: readonly MapNode[], from: string | null): Set<string> {
  if (from === null) return new Set(nodes.map((n) => n.id));
  const byId = new Map(nodes.map((n) => [n.id, n])), seen = new Set<string>(), todo = [from];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) { if (seen.has(id)) continue; seen.add(id); todo.push(...(byId.get(id)?.next ?? [])); }
  return seen;
}
