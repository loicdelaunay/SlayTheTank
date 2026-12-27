/** Placement des tanks sur le terrain, calculé d'après la place disponible. Pur, testé. */
/** `room` : largeur réservée à la plaque et aux altérations, sans déborder sur le voisin. */
export interface Slot { x: number; y: number; w: number; h: number; z: number; room: number; compact: boolean }
/** `foesLeft` : bord gauche du camp adverse, tanks et plaques compris. */
export interface StageLayout { portrait: boolean; compact: boolean; me: Slot; allies: Slot[]; enemies: Slot[]; foesLeft: number }

const RATIO = 214 / 340;
/** Centre de la caisse dans le dessin d'un ennemi (canon à gauche) ; 1 − x pour un joueur. */
export const HULL_X = 0.61;
export const PLATE = { full: 104, compact: 82, foot: 30, footCompact: 24 } as const;

/** Hauteur, en fraction du cadre, où s'accroche la plaque d'un dessin provisoire. */
const PLATE_AT = 0.87;
/**
 * Où accrocher la plaque d'une image détourée : juste au-dessus de l'engin, qu'il soit trapu ou tout en hauteur.
 * L'image tient dans 94 % × 86 % du cadre, posée à 12 % du bas (`.tank img` dans base.css). La plaque ne monte
 * jamais plus haut que la place prévue pour elle au-dessus du terrain.
 */
export function plateAt(slot: Pick<Slot, 'y' | 'h' | 'compact'>, img: { w: number; h: number }, enemy: boolean): number {
  const top = 0.12 + Math.min(0.86, 0.94 / RATIO / (img.w / img.h)), gap = (slot.compact ? 3 : 10) / slot.h;
  const spare = enemy ? Math.max(0, slot.y - (slot.compact ? PLATE.compact : PLATE.full)) / slot.h : 0;
  return Math.min(top + gap, PLATE_AT + spare);
}

/** Largeur sous laquelle combat.css passe au format « téléphone debout ». */
export const PHONE_W = 560;
/** `photo` : images détourées, où le tank occupe toute la largeur du cadre. */
export function layoutStage(W: number, H: number, me: number, allies: number, enemies: readonly number[], photo = false): StageLayout {
  const hullX = photo ? 0.5 : HULL_X, spill = photo ? 1.12 : 1.42;
  // Un téléphone étroit reste en deux étages même quand la main sur deux rangs mange de la hauteur.
  const portrait = W < PHONE_W || (W < H * 0.95 && W < 760);
  const compact = portrait || H < 330 || W < 900;
  const head = compact ? PLATE.compact : PLATE.full, foot = compact ? PLATE.footCompact : PLATE.foot;
  const n = Math.max(1, enemies.length);
  // La largeur de place suit la racine de la taille : un petit tank garde une plaque lisible.
  const shares = enemies.map((s) => Math.sqrt(s)), total = shares.reduce((a, b) => a + b, 0) || 1;

  const row = (x0: number, x1: number, y0: number, y1: number, stagger: number): Slot[] => {
    const room = Math.max(40, y1 - y0 - head - foot);
    // Une seule plaque serrée suffit : toute la ligne passe au format compact, pour rester homogène.
    const tight = compact || shares.some((s) => ((x1 - x0) * s) / total < 200);
    let x = x0;
    return enemies.map((scale, i) => {
      const slot = ((x1 - x0) * (shares[i] ?? 1)) / total;
      // La caisse occupe 62 % du dessin, le reste est l'espace du canon : il peut déborder sur la place voisine.
      const w = Math.min(slot * (n > 1 ? spill : 1.05), (room / RATIO) * 0.96 * Math.min(1, scale), 520 * scale);
      const h = w * RATIO, lift = i % 2 ? Math.min(stagger, Math.max(0, room - h)) : 0;
      const s: Slot = { x: Math.min(x1 - w * 0.96, x + slot / 2 - w * hullX), y: y1 - foot - h - lift, w, h, z: i % 2 ? 1 : 2, room: slot, compact: tight };
      x += slot;
      return s;
    });
  };

  const edge = (foes: Slot[]): number => foes.reduce((x, s) => Math.min(x, s.x, s.x + s.w * hullX - Math.min(126, s.room - 6) / 2), W);

  if (portrait) {
    const split = Math.round(H * 0.55), roomMe = H - split - PLATE.compact - foot;
    const w = Math.min(W * (allies ? 0.5 : 0.62), (Math.max(50, roomMe) / RATIO) * 1.02) * Math.min(1.05, 0.7 + me * 0.32), h = w * RATIO;
    const meSlot: Slot = { x: allies ? 6 : W * 0.05, y: H - foot - 8 - h, w, h, z: 3, room: allies ? w : W * 0.6, compact: true };
    const cw = W - w - 16, ch = Math.min(64, (H - split - 12) / 3);
    const foes = row(4, W - 4, 0, split, 12);
    return { portrait, compact, me: meSlot, enemies: foes, foesLeft: edge(foes), allies: Array.from({ length: allies }, (_, i): Slot => ({ x: W - cw - 6, y: split + 8 + i * (ch + 4), w: cw, h: ch, z: 3, room: cw, compact: true })) };
  }

  const allyW = allies ? Math.min(224, Math.max(132, W * 0.16)) : 0;
  const start = W * ([0.5, 0.54, 0.47, 0.42, 0.4][n] ?? 0.4) + (allies ? W * 0.05 : 0);
  const room = H - head - foot;
  const w = Math.min((start - allyW) * 0.86, (room / RATIO) * 0.98, 540) * Math.min(1.05, 0.72 + me * 0.29), h = w * RATIO;
  const free = start - allyW - w;
  const ch = Math.min(compact ? 72 : 104, (H - 16) / Math.max(3, allies));
  const foes = row(start, W - 10, 0, H, H * 0.07);
  return {
    portrait, compact,
    me: { x: allyW + Math.min(free * 0.45, W * 0.05) + 6, y: H - foot - h, w, h, z: 3, room: Math.max(w, 150), compact },
    allies: Array.from({ length: allies }, (_, i): Slot => ({ x: 8, y: H - (allies - i) * (ch + 6), w: allyW, h: ch, z: 4, room: allyW, compact: compact || allyW < 200 })),
    enemies: foes, foesLeft: edge(foes),
  };
}
