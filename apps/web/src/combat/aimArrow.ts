/** Flèche de visée, de la carte au pointeur : un chapelet de chevrons le long d'une courbe. Pur, testé. */
export interface Pt { x: number; y: number }
export interface Chevron extends Pt { /** Degrés, 0 vers le haut. */ turn: number; scale: number }

export const CHEVRONS = 14;
export function aimChevrons(from: Pt, to: Pt, n = CHEVRONS): Chevron[] {
  // La courbe part vers le haut, comme une carte qu'on lève, puis s'incline vers la cible.
  const lift = Math.max(60, Math.abs(to.x - from.x) * 0.28), c = { x: from.x + (to.x - from.x) * 0.18, y: Math.min(from.y, to.y) - lift * (to.y < from.y ? 0.35 : 1) };
  const at = (t: number): Pt => ({ x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * c.x + t * t * to.x, y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * c.y + t * t * to.y });
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1), p = at(t), a = at(Math.max(0, t - 0.02)), b = at(Math.min(1, t + 0.02));
    return { ...p, turn: (Math.atan2(b.x - a.x, a.y - b.y) * 180) / Math.PI, scale: i === n - 1 ? 1.9 : 0.55 + 0.5 * t };
  });
}
