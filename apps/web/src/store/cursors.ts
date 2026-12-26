/**
 * Curseurs des alliés, en direct. Hors du magasin React : une vingtaine de positions par seconde et par joueur ne doit
 * redessiner aucun écran. Chaque écran a sa taille et sa disposition : une position se dit par rapport à un repère commun.
 */
import type { CursorAt } from '@angle-mort/server/protocol';

export interface AllyCursor { at: CursorAt; /** Heure du dernier mouvement. */ moved: number }
const cursors = new Map<string, AllyCursor>();
let wake: (() => void) | null = null;
export const allyCursors = (): ReadonlyMap<string, AllyCursor> => cursors;
export const onCursor = (f: (() => void) | null): void => { wake = f; };
export function putCursor(from: string, at: CursorAt | null): void {
  if (at) cursors.set(from, { at, moved: performance.now() }); else cursors.delete(from);
  wake?.();
}
export function clearCursors(): void { cursors.clear(); wake?.(); }

export interface Box { id: string; left: number; top: number; width: number; height: number }
const mill = (v: number, from: number, size: number): number => Math.max(-9999, Math.min(9999, Math.round(((v - from) / Math.max(1, size)) * 1000)));
export const within = (b: Box, x: number, y: number): CursorAt => ({ on: b.id, x: mill(x, b.left, b.width), y: mill(y, b.top, b.height) });

/** Marge autour d'un tank, en part de sa boîte, où le pointeur lui reste attaché. */
const REACH = 0.18;
/**
 * Repère le plus parlant sous un point : le tank survolé, sinon le terrain ; sans terrain (carte, choix), le repère le
 * plus proche. `null` si l'écran n'a rien de commun avec celui des alliés.
 */
export function anchorAt(x: number, y: number, boxes: readonly Box[]): CursorAt | null {
  const stage = boxes.find((b) => b.id === 'stage');
  let best: Box | null = null, dist = Infinity;
  for (const b of boxes) {
    if (b === stage || b.width <= 0) continue;
    const dx = Math.max(b.left - x, 0, x - b.left - b.width), dy = Math.max(b.top - y, 0, y - b.top - b.height);
    if (stage && (dx > b.width * REACH || dy > b.height * REACH)) continue;
    const d = Math.hypot(dx, dy) * 1000 + Math.hypot(x - b.left - b.width / 2, y - b.top - b.height / 2);
    if (d < dist) { dist = d; best = b; }
  }
  const on = best ?? stage;
  return on ? within(on, x, y) : null;
}
