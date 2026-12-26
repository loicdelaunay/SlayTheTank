/** Géométrie de la main en éventail, ou sur deux rangs quand elle est trop serrée pour un doigt. Pur, testé. */
export interface HandBox { /** Largeur et hauteur disponibles. */ w: number; h: number; /** Largeur d'une carte au repos, puis agrandie. */ card: number; big: number }
export interface HandPlan { rows: 1 | 2; perRow: number; step: number; left: (i: number) => number; up: (i: number) => number; at: (x: number, y: number) => number }

export const CARD_RATIO = 208 / 150;
/** Bande visible minimale d'une carte recouverte par sa voisine, au doigt. */
export const MIN_TOUCH = 44;

const stepFor = (n: number, w: number, card: number, max = card * 1.04): number => (n > 1 ? Math.min(max, (w - card - 8) / (n - 1)) : 0);
/** Un rang suffit-il ? `card` : largeur d'une carte quand la main tient sur un rang. */
export const needsTwoRows = (n: number, w: number, card: number): boolean => n > 1 && stepFor(n, w, card) < MIN_TOUCH;

export function planHand(n: number, box: HandBox, rows: 1 | 2): HandPlan {
  const perRow = rows === 2 ? Math.ceil(n / 2) : n;
  const step = rows === 2 ? (perRow > 1 ? Math.min(box.card + 4, (box.w - box.card) / (perRow - 1)) : 0) : stepFor(n, box.w, box.card);
  const rowOf = (i: number): 0 | 1 => (rows === 2 && i < perRow ? 1 : 0), inRow = (r: 0 | 1): number => (rows === 1 ? n : r === 1 ? perRow : n - perRow);
  const start = (r: 0 | 1): number => (box.w - box.card - step * (inRow(r) - 1)) / 2;
  const colOf = (i: number): number => (rows === 2 && i >= perRow ? i - perRow : i);
  const lift = rows === 2 ? Math.max(0, box.h - box.card * CARD_RATIO) : 0;
  return {
    rows, perRow, step,
    left: (i) => start(rowOf(i)) + colOf(i) * step,
    up: (i) => (rowOf(i) === 1 ? lift : 0),
    // Carte sous le doigt : la bande visible va jusqu'au bord de la suivante.
    at: (x, y) => {
      const r = rows === 2 && y < lift ? 1 : 0, k = inRow(r);
      const col = k > 1 ? Math.min(k - 1, Math.max(0, Math.floor((x - start(r)) / step))) : 0;
      return n === 0 ? -1 : r === 1 || rows === 1 ? col : perRow + col;
    },
  };
}
/** Place d'une carte agrandie : entière à l'écran, et dans la zone libre si on lui en donne une. */
export function placeBig(left: number, box: HandBox, free: readonly [number, number] | null): number {
  const over = (box.big - box.card) / 2;
  const [a, b] = free ?? [-5, box.w + 5];
  // Zone trop étroite : on colle à gauche, le côté sans ennemi.
  return Math.max(a + over, Math.min(b - box.card - over, left));
}

/**
 * Place des explications, dans le repère de la main : contre la carte agrandie, à droite si elles tiennent à l'écran,
 * sinon à gauche ; au-dessus quand aucun côté n'offre la place. `leftFirst` : l'ennemi est à droite, tout près.
 */
export function placePop(big: number, box: HandBox & { x: number }, screen: number, portrait: boolean, leftFirst = false): { x: number; w: number; above: boolean } {
  const gap = 10, want = 250, least = 170, right = screen - 6 - (box.x + big + box.big + gap), left = box.x + big - gap - 6;
  if (!portrait && Math.max(right, left) >= least) {
    const side = !(leftFirst && left >= least) && right >= Math.min(want, left) ? right : left, w = Math.min(want, side);
    return { x: side === right && !(leftFirst && left >= least) ? big + box.big + gap : big - gap - w, w, above: false };
  }
  const w = Math.min(320, screen - 12);
  return { x: Math.max(6, Math.min(screen - 6 - w, box.x + big + box.big / 2 - w / 2)) - box.x, w, above: true };
}
