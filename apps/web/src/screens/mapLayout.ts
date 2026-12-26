/** Géométrie du plan de l'acte. `long` suit les salles, `cross` les colonnes. Pur, testé. */
export const FLOORS = 16, COLS = 7;
export interface MapPlan { wide: boolean; dense: boolean; step: number; long: number; cross: number; pad: number; /** Diamètre d'une salle, et hauteur sensible au doigt. */ node: number; hit: number }

/** Prise au doigt. Sur un plan serré, elle mord à peine sur la voisine, décalée d'une demi-salle (RunMap). */
const MIN_HIT = 44;
/** Sous cette hauteur, le plan ne rentre plus : il défile. */
const LEAST = 232;
export function planMap(w: number, h: number): MapPlan {
  const wide = w > h * 1.05;
  const step = wide ? Math.max(74, (w - 150) / FLOORS) : 84, long = step * FLOORS + 130;
  if (!wide) return { wide, dense: true, step, long, cross: w - 4, pad: 32, node: 40, hit: 48 };
  // Plan couché : toujours entier en hauteur, quitte à réduire les salles, pour qu'aucune route ouverte ne se cache.
  const cross = Math.max(LEAST, h - 2), dense = h < 420, pad = dense ? Math.max(20, Math.min(27, cross * 0.085)) : 46, gap = (cross - pad * 2) / (COLS - 1);
  const node = dense ? Math.min(40, Math.max(28, Math.floor(gap - 6))) : 46;
  return { wide, dense, step, long, cross, pad, node, hit: Math.max(node, Math.min(48, Math.max(MIN_HIT, Math.floor(gap)))) };
}
