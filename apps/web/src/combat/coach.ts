/** Bulles du premier combat : chacune attend le moment où elle sert, et ne se montre qu'une fois. Pur, testé. */
import type { ShotPreview } from '@angle-mort/engine';
import type { Rect } from './chips.ts';

export const TIPS = ['intent', 'pierce', 'bounce', 'wear', 'plating'] as const;
export type TipId = (typeof TIPS)[number];

export interface CoachScene {
  /** Le joueur a la main et rien ne bouge à l'écran. */
  calm: boolean;
  preview: ShotPreview | null;
  /** Une carte ou un ravitaillement est en main, cible survolée ou non. */
  aiming: boolean;
  /** Ennemi dont un ricochet vient d'user le blindage, encore en vie. */
  worn: string | null;
  /** Premier ennemi qui va tirer sur le joueur. */
  shooter: string | null;
  /** Renfort du joueur, 0 si rien n'est annoncé contre lui. */
  plating: number;
  /** Plus rien à jouer, ou fin de tour demandée, alors que des dégâts sont annoncés. */
  ending: boolean;
}
export interface Tip { id: TipId; /** Ce que la bulle montre du doigt. */ unit?: string; segment?: ShotPreview['segments'][number] }

export function nextTip(s: CoachScene, seen: readonly string[]): Tip | null {
  const fresh = (id: TipId): boolean => !seen.includes(id);
  const aimed = s.preview?.segments.find((x) => x.why === 'aimed'), bounce = s.preview?.segments.find((x) => x.why === 'bounce');
  if (aimed && fresh('pierce')) return { id: 'pierce', segment: aimed };
  if (aimed && bounce && fresh('bounce')) return { id: 'bounce', segment: bounce };
  if (!s.calm || s.preview) return null;
  if (s.worn && fresh('wear')) return { id: 'wear', unit: s.worn };
  if (s.shooter && fresh('intent')) return { id: 'intent', unit: s.shooter };
  if ((s.plating > 0 || s.ending) && fresh('plating')) return { id: 'plating' };
  return null;
}

const cover = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** Place une bulle près de ce qu'elle explique, sans le cacher, et en cachant le moins possible du reste. */
export function placeBubble(anchor: Rect, size: { w: number; h: number }, stage: { w: number; h: number }, avoid: readonly Rect[]): { x: number; y: number } {
  const gap = 12, cx = anchor.x + anchor.w / 2 - size.w / 2, cy = anchor.y + anchor.h / 2 - size.h / 2;
  const spots = [[cx, anchor.y + anchor.h + gap], [cx, anchor.y - size.h - gap], [anchor.x - size.w - gap, cy], [anchor.x + anchor.w + gap, cy], [anchor.x - size.w - gap, anchor.y + anchor.h + gap], [anchor.x + anchor.w + gap, anchor.y + anchor.h + gap], [4, 4], [stage.w - size.w - 4, 4], [4, stage.h - size.h - 4], [stage.w - size.w - 4, stage.h - size.h - 4], [(stage.w - size.w) / 2, (stage.h - size.h) / 2]] as const;
  let best = { x: 4, y: 4 }, cost = Infinity;
  for (const [i, [x0, y0]] of spots.entries()) {
    const x = Math.min(stage.w - size.w - 4, Math.max(4, x0)), y = Math.min(stage.h - size.h - 4, Math.max(4, y0)), r = { x, y, ...size };
    const c = (cover(r, anchor) * 40 + avoid.reduce((n, o) => n + cover(r, o) * 3, 0)) / (size.w * size.h) + i * 0.03;
    if (c < cost) { cost = c; best = { x, y }; }
  }
  return best;
}
