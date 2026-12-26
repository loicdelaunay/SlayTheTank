/** Étiquettes de prévision : lesquelles montrer, et où les poser sans cacher les plaques. Pur, testé. */
import type { ShotPreview } from '@angle-mort/engine';

type Segment = ShotPreview['segments'][number];
export interface Rect { x: number; y: number; w: number; h: number }

export const MAX_CHIPS = 5;
/**
 * Segments à étiqueter. Un tir sur tous montre d'abord chaque cible directe, puis les rebonds et traversées les
 * plus probables s'il reste de la place ; un tir simple garde l'ordre du trajet.
 */
export function pickSegments(segments: readonly Segment[], max = MAX_CHIPS): Segment[] {
  const direct = segments.filter((s) => s.why === 'aimed');
  if (direct.length <= 1) return segments.slice(0, max);
  const rest = segments.filter((s) => s.why !== 'aimed').sort((a, b) => b.reach - a.reach);
  return [...direct, ...rest.slice(0, Math.max(0, max - direct.length))];
}
/** Obus reçus par chaque cible directe : « 4 ×3 ». */
export const shellsEach = (preview: Pick<ShotPreview, 'segments' | 'shells'>): number =>
  Math.max(1, Math.round(preview.shells / Math.max(1, preview.segments.filter((s) => s.why === 'aimed').length)));

const overlap = (a: Rect, b: Rect, pad = 0): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w + pad) - Math.max(a.x, b.x - pad)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h + pad) - Math.max(a.y, b.y - pad));

/** Pose chaque étiquette au plus près de son impact, en évitant `avoid` (plaques, intentions, alliés) et les autres. */
export function placeChips(impacts: readonly { x: number; y: number }[], chip: { w: number; h: number }, stage: { w: number; h: number }, avoid: readonly Rect[]): Rect[] {
  const placed: Rect[] = [], area = chip.w * chip.h;
  for (const p of impacts) {
    let best: Rect | null = null, cost = Infinity;
    for (const [i, dy] of [16, -chip.h - 16, chip.h + 22, -chip.h * 2 - 24, chip.h * 2 + 28, -chip.h / 2].entries()) for (const [j, dx] of [-0.5, -1.12, 0.12, -1.7, 0.7].entries()) {
      if (i === 5 && dx === -0.5) continue; // en plein sur l'impact
      const r: Rect = { x: Math.min(stage.w - chip.w - 4, Math.max(4, p.x + dx * chip.w)), y: Math.min(stage.h - chip.h - 4, Math.max(4, p.y + dy)), ...chip };
      const hidden = avoid.reduce((n, o) => n + overlap(r, o, 2), 0), crossed = placed.reduce((n, o) => n + overlap(r, o, 5), 0);
      const c = (hidden * 6 + crossed * 9) / area + i * 0.35 + j * 0.2;
      if (c < cost) { cost = c; best = r; }
    }
    if (best) placed.push(best);
  }
  return placed;
}
