/**
 * Tanks provisoires dessinés à partir de TankLook : vue de côté, canon vers la droite, sol à y = 184.
 * Le relief « plastique peint » vient du filtre #am-kit (voir defs.tsx).
 */
import type { TankLook } from '@angle-mort/engine';
import { at, circle, g, hash, hex, line, mix, p, pick, r1, rand, shade } from './svg.ts';

export const TANK_BOX = { w: 340, h: 214, ground: 184 } as const;
export const SIZE_SCALE: Record<TankLook['size'], number> = { s: 0.74, m: 0.88, l: 1, xl: 1.16 };

interface Pt { x: number; y: number }
interface Hull { body: string; deck: string; lower?: string; gear: string; far: string; over?: string; mount: Pt; front: Pt; rear: Pt; rivets: [number, number, number, number, number][]; nose: Pt; side: [number, number, number, number]; spring?: string }
interface Turret { body: string; deck: string; extra: string; gun: Pt; gun2?: Pt; top: Pt; decal: Pt }

const RUBBER = '#26221e';
const STEEL = '#6f6a62';

/** Roue pleine : bandage, disque peint, moyeu, boulons. */
const wheel = (x: number, y: number, r: number, paint: string, bolts = 5): string => {
  let s = circle(x, y, r, RUBBER) + circle(x - 0.4, y - 0.6, r * 0.74, shade(paint, -0.32)) + circle(x - 0.8, y - 1, r * 0.66, shade(paint, 0.06));
  s += circle(x, y, r * 0.4, shade(paint, -0.34)) + circle(x - 0.4, y - 0.6, r * 0.27, shade(paint, 0.22));
  for (let i = 0; i < bolts; i++) {
    const a = (i / bolts) * Math.PI * 2 + 0.4;
    s += circle(x + Math.cos(a) * r * 0.53, y + Math.sin(a) * r * 0.53, r * 0.075, shade(paint, -0.5));
  }
  return s;
};
/** Barbotin denté. */
const sprocket = (x: number, y: number, r: number, paint: string): string =>
  circle(x, y, r, 'none', `stroke="${STEEL}" stroke-width="4" stroke-dasharray="3.4 3"`) + circle(x, y, r - 1, shade(paint, -0.38)) +
  circle(x - 0.4, y - 0.6, r * 0.68, shade(paint, 0.04)) + circle(x, y, r * 0.3, shade(paint, -0.45)) + circle(x - 0.4, y - 0.6, r * 0.2, shade(paint, 0.2));

const track = (x0: number, x1: number, top: number, bottom: number, paint: string, o: { wheels: number; r: number; rollers?: number; bolts?: number }): { near: string; far: string } => {
  const h = bottom - top, e = Math.min(16, h * 0.42);
  const path = `M${x0 + e} ${top}H${x1 - e}Q${x1 + 1} ${top + 1} ${x1} ${top + e * 0.9}Q${x1 - 2} ${top + e * 1.5} ${x1 - e * 1.5} ${bottom - 3}Q${x1 - e * 1.9} ${bottom} ${x1 - e * 2.4} ${bottom}H${x0 + e * 2.4}Q${x0 + e * 1.9} ${bottom} ${x0 + e * 1.5} ${bottom - 3}Q${x0 + 2} ${top + e * 1.5} ${x0} ${top + e * 0.9}Q${x0 - 1} ${top + 1} ${x0 + e} ${top}Z`;
  const links = p(path, '#1d1814') + line(path, '#3a332b', 9, 'stroke-linejoin="round"') + line(path, '#8a7d6b', 8, 'stroke-dasharray="4.6 3.2" opacity=".85"') + line(path, '#b9aa90', 2, 'stroke-dasharray="4.6 3.2" opacity=".5" transform="translate(-.6 -2.4)"');
  let w = sprocket(x0 + e * 0.95, top + e * 0.95, e * 0.78, paint) + sprocket(x1 - e * 0.95, top + e * 0.95, e * 0.78, paint);
  for (let i = 0; i < (o.rollers ?? 0); i++) w += wheel(x0 + e * 2.6 + ((x1 - x0 - e * 5.2) * i) / Math.max(1, (o.rollers ?? 1) - 1), top + 5.5, 4.4, paint, 0);
  const a = x0 + e * 1.9 + o.r * 0.55, b = x1 - e * 1.9 - o.r * 0.55;
  for (let i = 0; i < o.wheels; i++) w += wheel(a + ((b - a) * i) / Math.max(1, o.wheels - 1), bottom - o.r - 2.5, o.r, paint, o.bolts ?? 5);
  return { near: links + w, far: g(p(path, '#15110e') + line(path, '#2b2520', 9) + line(path, '#4d443a', 8, 'stroke-dasharray="4.6 3.2"'), 'transform="translate(-9 -7)"') };
};

const HULLS: Record<TankLook['hull'], (c: string) => Hull> = {
  light: (c) => {
    const t = track(38, 220, 138, 184, c, { wheels: 5, r: 15.5, bolts: 6 });
    return { body: 'M32 128L48 110L150 105L188 110L232 136L226 146L40 148Z', deck: 'M48 110L58 103L152 99L190 106L188 110L150 105Z', gear: t.near, far: t.far, mount: { x: 122, y: 108 }, front: { x: 200, y: 118 }, rear: { x: 44, y: 112 }, nose: { x: 228, y: 138 }, rivets: [[56, 116, 140, 112, 8]], side: [58, 118, 84, 20] };
  },
  boxy: (c) => {
    const t = track(28, 236, 142, 184, c, { wheels: 6, r: 12, rollers: 4, bolts: 4 });
    return { body: 'M28 104L38 94L196 94L206 104L208 124L236 129L240 150L28 150Z', deck: 'M38 94L48 87L202 87L212 98L206 104L196 94Z', gear: t.near, far: t.far, mount: { x: 118, y: 95 }, front: { x: 206, y: 112 }, rear: { x: 34, y: 100 }, nose: { x: 238, y: 140 }, rivets: [[36, 108, 200, 108, 15], [36, 143, 230, 143, 17]], side: [44, 112, 96, 24], spring: 'M208 124L236 129' };
  },
  sloped: (c) => {
    const t = track(30, 232, 140, 184, c, { wheels: 5, r: 16, bolts: 8 });
    return { body: 'M22 126L60 101L166 99L246 140L236 152L34 152Z', deck: 'M60 101L70 94L170 92L188 100L166 99Z', gear: t.near, far: t.far, mount: { x: 122, y: 101 }, front: { x: 206, y: 119 }, rear: { x: 42, y: 113 }, nose: { x: 240, y: 142 }, rivets: [[64, 108, 160, 106, 9]], side: [62, 112, 100, 24], spring: 'M166 99L176 150' };
  },
  long: (c) => {
    const t = track(12, 254, 142, 184, c, { wheels: 8, r: 11.5, rollers: 5, bolts: 0 });
    return { body: 'M10 126L26 108L204 106L260 136L254 152L14 152Z', deck: 'M26 108L36 100L208 98L222 106L204 106Z', gear: t.near, far: t.far, mount: { x: 134, y: 107 }, front: { x: 226, y: 121 }, rear: { x: 20, y: 114 }, nose: { x: 256, y: 142 }, rivets: [[30, 116, 200, 114, 14]], side: [34, 118, 120, 22], spring: 'M204 106L212 150' };
  },
  bunker: (c) => {
    const t = track(22, 240, 146, 184, c, { wheels: 7, r: 11, bolts: 4 });
    return { body: 'M20 104L42 80L186 78L234 114L242 154L20 154Z', deck: 'M42 80L54 71L192 69L204 78L186 78Z', lower: 'M22 134L242 134L242 160L30 160Z', gear: t.near, far: t.far, mount: { x: 118, y: 80 }, front: { x: 214, y: 104 }, rear: { x: 30, y: 98 }, nose: { x: 240, y: 146 }, rivets: [[40, 90, 184, 88, 13], [28, 128, 232, 128, 18]], side: [44, 98, 106, 28], spring: 'M186 78L196 133' };
  },
  halftrack: (c) => {
    const t = track(22, 142, 140, 184, c, { wheels: 4, r: 13, bolts: 5 });
    return { body: 'M22 110L120 104L126 82L160 82L176 108L228 114L236 134L230 150L24 150Z', deck: 'M22 110L32 102L120 97L120 104Z', gear: t.near + wheel(203, 164, 20, c, 6) + p('M176 150Q180 136 203 136Q226 136 231 150L224 150Q218 143 203 143Q188 143 184 150Z', shade(c, -0.2)), far: t.far + circle(194, 158, 18, '#15110e'), over: p('M131 87L156 87L167 106L131 106Z', '#bcd3d8', 'stroke="#2a2622" stroke-width="2"') + p('M134 90L146 90L138 103L134 103Z', '#fff', 'opacity=".55"') + line('M190 116L190 128M198 117L198 129M206 118L206 130', shade(c, -0.45), 2.4), mount: { x: 74, y: 107 }, front: { x: 118, y: 100 }, rear: { x: 28, y: 114 }, nose: { x: 232, y: 142 }, rivets: [[30, 118, 118, 112, 8]], side: [32, 118, 78, 20] };
  },
  cart: (c) => {
    let spokes = '';
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; spokes += line(`M140 154L${r1(140 + Math.cos(a) * 25)} ${r1(154 + Math.sin(a) * 25)}`, shade(c, -0.1), 4); }
    const w = circle(140, 154, 30, RUBBER) + circle(140, 154, 25.5, '#4c4238') + spokes + circle(140, 154, 26, 'none', `stroke="${shade(c, 0.05)}" stroke-width="4"`) + circle(140, 154, 8, shade(c, -0.35)) + circle(139.4, 153.2, 4.6, shade(c, 0.25));
    return { body: 'M84 126L96 116L182 112L204 128L196 142L92 144Z', deck: 'M96 116L104 109L184 105L196 112L182 112Z', gear: w, far: circle(131, 148, 28, '#15110e') + line('M96 138L20 178', shade(c, -0.45), 9, 'stroke-linecap="round"') + line('M96 136L20 176', shade(c, -0.1), 5, 'stroke-linecap="round"') + p('M8 170L30 172L24 186L6 184Z', shade(c, -0.3)), mount: { x: 138, y: 114 }, front: { x: 188, y: 120 }, rear: { x: 92, y: 120 }, nose: { x: 202, y: 134 }, rivets: [[100, 122, 176, 118, 7]], side: [104, 122, 60, 14] };
  },
  legs: (c) => {
    const leg = (x: number, dir: number, k: number): string => {
      const c1 = shade(c, k), kx = x + dir * 34, fx = x + dir * 44;
      return line(`M${x} 124L${kx} 104L${fx} 178`, '#1a1612', 15, 'stroke-linejoin="round" stroke-linecap="round"') + line(`M${x} 124L${kx} 104L${fx} 178`, c1, 11, 'stroke-linejoin="round" stroke-linecap="round"') + line(`M${x} 121L${kx} 101L${fx - 1} 170`, shade(c, k + 0.25), 2.4, 'stroke-linejoin="round" stroke-linecap="round"') + circle(kx, 104, 9, STEEL) + circle(kx - 0.6, 103, 5.4, shade(c, 0.2)) + p(`M${fx - 14} 184L${fx - 9} 174L${fx + 9} 174L${fx + 14} 184Z`, shade(c, k - 0.25));
    };
    return { body: 'M62 102L88 84L182 82L222 106L204 130L78 132Z', deck: 'M88 84L98 77L186 75L198 82L182 82Z', gear: leg(92, -1, -0.12) + leg(188, 1, -0.12), far: leg(112, -1, -0.5) + leg(168, 1, -0.5), mount: { x: 134, y: 85 }, front: { x: 208, y: 100 }, rear: { x: 72, y: 96 }, nose: { x: 218, y: 116 }, rivets: [[92, 94, 180, 92, 9], [84, 124, 198, 122, 11]], side: [94, 100, 90, 18] };
  },
  train: (c) => {
    let w = '';
    for (const x of [48, 88, 168, 208]) w += circle(x, 162, 17, '#2a2622') + circle(x, 162, 14.5, '#7b746a') + circle(x, 162, 11, shade(c, -0.25)) + circle(x, 162, 4, '#c9c3b6') + line(`M${x - 10} 162H${x + 10}M${x} 152V172`, '#4a443c', 2);
    const rails = p('M-4 180H262V185H-4Z', '#8a8378') + p('M-4 180H262V181.500H-4Z', '#d9d3c6');
    let ties = '';
    for (let x = 4; x < 260; x += 24) ties += p(`M${x} 185H${x + 13}V190H${x}Z`, '#6b4c2e');
    return { body: 'M14 114L26 104L230 104L242 114L242 144L14 144Z', deck: 'M26 104L36 96L238 96L246 106L242 114L230 104Z', gear: ties + rails + w + line('M48 162H88M168 162H208', '#c9c3b6', 4), far: '', over: circle(248, 132, 6, '#8a8378') + p('M236 128h10v8h-10z', '#5c564d') + circle(8, 132, 6, '#8a8378') + p('M8 128h10v8H8z', '#5c564d'), mount: { x: 128, y: 105 }, front: { x: 236, y: 118 }, rear: { x: 24, y: 110 }, nose: { x: 246, y: 140 }, rivets: [[22, 118, 236, 118, 20], [22, 138, 236, 138, 20]], side: [30, 121, 130, 14] };
  },
};

const hatch = (x: number, y: number, c: string, r = 13): string =>
  p(`M${x - r} ${y}Q${x - r} ${y - 8} ${x} ${y - 8}Q${x + r} ${y - 8} ${x + r} ${y}Z`, shade(c, -0.18)) + `<ellipse cx="${x}" cy="${y - 7.5}" rx="${r}" ry="3.6" fill="${shade(c, 0.24)}"/><ellipse cx="${x}" cy="${y - 7}" rx="${r * 0.62}" ry="2" fill="${shade(c, -0.42)}"/>`;

const TURRETS: Record<TankLook['turret'], (c: string, a: string) => Turret> = {
  none: (c) => ({ body: '', deck: '', extra: at(0, 0, hatch(-20, -4, c)), gun: { x: 0, y: 0 }, top: { x: -20, y: -14 }, decal: { x: -999, y: 0 } }),
  dome: (c) => ({ body: 'M-46 3C-50 -20 -28 -43 2 -43C32 -43 50 -22 50 3Z', deck: 'M-28 -31C-18 -41 -8 -43 2 -43C16 -43 28 -38 35 -31C20 -37 -10 -38 -28 -31Z', extra: hatch(-10, -40, c), gun: { x: 42, y: -17 }, top: { x: -10, y: -50 }, decal: { x: -14, y: -16 } }),
  box: (c) => ({ body: 'M-48 3L-54 -28L-44 -36L30 -36L48 -22L50 3Z', deck: 'M-44 -36L-34 -44L34 -44L52 -29L48 -22L30 -36Z', extra: hatch(-12, -40, c) + line('M30 -36L34 3', shade(c, -0.35), 1.4), gun: { x: 46, y: -15 }, top: { x: -12, y: -50 }, decal: { x: -20, y: -16 } }),
  cone: (c) => ({ body: 'M-42 3L-26 -38L20 -42L44 3Z', deck: 'M-26 -38Q-4 -50 20 -42Q-2 -38 -26 -38Z', extra: hatch(-4, -42, c, 11), gun: { x: 31, y: -17 }, top: { x: -4, y: -52 }, decal: { x: -8, y: -15 } }),
  wide: (c) => ({ body: 'M-72 -6L-66 -26L-30 -34L30 -34L70 -13L60 3L-54 3Z', deck: 'M-66 -26L-30 -34L30 -34L70 -13L26 -26L-26 -26Z', extra: hatch(-16, -31, c) + line('M-26 -26L-34 3M26 -26L36 3', shade(c, -0.32), 1.4), gun: { x: 58, y: -11 }, top: { x: -16, y: -41 }, decal: { x: -4, y: -12 } }),
  tower: (c) => ({ body: 'M-42 3L-46 -62L-34 -70L28 -70L42 -58L46 3Z', deck: 'M-34 -70L-24 -78L34 -78L48 -65L42 -58L28 -70Z', extra: hatch(-4, -74, c) + line('M28 -70L32 3', shade(c, -0.35), 1.4) + p('M-34 -52h14v5h-14z', '#1c1815'), gun: { x: 42, y: -34 }, top: { x: -4, y: -84 }, decal: { x: -12, y: -28 } }),
  twin: (c) => ({ body: 'M-62 3C-64 -16 -50 -30 -34 -30C-18 -30 -8 -16 -8 3ZM6 3C4 -18 20 -34 38 -34C54 -34 66 -18 66 3Z', deck: 'M-50 -23C-44 -29 -24 -29 -18 -23C-28 -26 -40 -26 -50 -23ZM20 -27C28 -34 46 -34 54 -27C44 -30 30 -30 20 -27Z', extra: hatch(-38, -27, c, 9) + hatch(32, -31, c, 9), gun: { x: 58, y: -14 }, gun2: { x: -16, y: -13 }, top: { x: -38, y: -36 }, decal: { x: 32, y: -12 } }),
  casemate: (c) => ({ body: 'M-78 5L-60 -32L-46 -39L30 -39L78 5Z', deck: 'M-46 -39L-34 -47L34 -47L46 -36L30 -39Z', extra: hatch(-22, -43, c) + line('M30 -39L40 5', shade(c, -0.35), 1.6), gun: { x: 54, y: -13 }, top: { x: -22, y: -53 }, decal: { x: -20, y: -15 } }),
  crane: (_c, a) => ({ body: 'M-40 3L-40 -28L-28 -36L16 -36L30 -22L34 3Z', deck: 'M-28 -36L-20 -43L20 -43L34 -28L30 -22L16 -36Z', extra: line('M-6 -34L92 -88', shade(a, -0.45), 12, 'stroke-linecap="round"') + line('M-6 -35L92 -89', a, 8, 'stroke-linecap="round"') + line('M2 -36L88 -83', shade(a, -0.35), 1.6, 'stroke-dasharray="7 5"') + line('M92 -86V-48', '#1c1815', 1.6) + line('M92 -48q0 10 -7 9t-4 -8', STEEL, 4, 'stroke-linecap="round"') + circle(92, -88, 5.5, STEEL) + p('M-32 -28h20v14h-20z', '#bcd3d8', 'stroke="#2a2622" stroke-width="1.6"') + line('M-30 -34L-46 -62L92 -89', '#2a2622', 1.4), gun: { x: 30, y: -10 }, top: { x: -30, y: -44 }, decal: { x: 8, y: -13 } }),
  dish: (_c, a) => ({ body: 'M-38 3L-34 -18L-24 -24L22 -24L32 -14L36 3Z', deck: 'M-24 -24L-16 -30L26 -30L36 -20L32 -14L22 -24Z', extra: line('M-2 -26V-48', STEEL, 8) + p('M-22 -92C-30 -64 -6 -40 24 -44C10 -52 -10 -72 -22 -92Z', shade(a, -0.25)) + p('M-22 -92C-10 -92 26 -60 24 -44C10 -52 -10 -72 -22 -92Z', shade(a, 0.28)) + line('M2 -66L22 -80', '#2a2622', 2.4) + circle(23, -81, 4.6, '#d9361e'), gun: { x: 30, y: -9 }, top: { x: -20, y: -32 }, decal: { x: 0, y: -10 } }),
  silo: (c, a) => ({ body: 'M-52 3L-52 -14L-44 -20L40 -20L48 -12L50 3Z', deck: 'M-44 -20L-36 -26L44 -26L54 -17L48 -12L40 -20Z', extra: [-34, -10, 14].map((x) => p(`M${x} -20V-64Q${x} -70 ${x + 10} -84Q${x + 20} -70 ${x + 20} -64V-20Z`, shade(c, -0.12)) + p(`M${x} -62Q${x} -70 ${x + 10} -84Q${x + 20} -70 ${x + 20} -62Z`, a) + line(`M${x + 4} -58V-24`, shade(c, 0.4), 2.4) + p(`M${x - 2} -40h24v6h-24z`, shade(c, -0.4))).join(''), gun: { x: 44, y: -6 }, top: { x: -44, y: -28 }, decal: { x: -999, y: 0 } }),
};

/** Canon posé en (x, y) ; renvoie le dessin et le bout du tube. */
const gunArt = (kind: TankLook['gun'], x: number, y: number, c: string, a: string): { s: string; tip: Pt } => {
  const tube = (len: number, w: number, taper = 0.72): string => {
    const h = w / 2, e = h * taper;
    return p(`M${x - 6} ${y - h}L${x + len} ${y - e}V${y + e}L${x - 6} ${y + h}Z`, shade(c, -0.06)) + p(`M${x - 6} ${y - h}L${x + len} ${y - e}V${y - e * 0.3}L${x - 6} ${y - h * 0.3}Z`, shade(c, 0.34)) + p(`M${x - 6} ${y + h * 0.42}L${x + len} ${y + e * 0.42}V${y + e}L${x - 6} ${y + h}Z`, shade(c, -0.42));
  };
  const brake = (bx: number, w: number): string => p(`M${bx} ${y - w / 2}h${w * 0.95}q3 ${w / 2} 0 ${w}h-${w * 0.95}z`, shade(c, -0.12)) + p(`M${bx + w * 0.26} ${y - w / 2}h${w * 0.22}v${w}h-${w * 0.22}z`, '#1c1815') + p(`M${bx} ${y - w / 2}h${w * 0.95}v2.200h-${w * 0.95}z`, shade(c, 0.4));
  const collar = (w: number): string => p(`M${x - 8} ${y - w / 2}Q${x + 10} ${y - w / 2 + 1} ${x + 12} ${y - w * 0.24}V${y + w * 0.24}Q${x + 10} ${y + w / 2 - 1} ${x - 8} ${y + w / 2}Z`, shade(c, -0.14)) + p(`M${x - 8} ${y - w / 2}Q${x + 10} ${y - w / 2 + 1} ${x + 12} ${y - w * 0.24}L${x - 8} ${y - w * 0.16}Z`, shade(c, 0.26));
  switch (kind) {
    case 'none': return { s: '', tip: { x: x + 6, y } };
    case 'short': return { s: tube(40, 15, 0.9) + p(`M${x + 38} ${y - 8}h7v16h-7z`, shade(c, -0.2)) + collar(28), tip: { x: x + 46, y } };
    case 'long': return { s: tube(96, 10) + brake(x + 94, 13) + collar(26), tip: { x: x + 108, y } };
    case 'huge': return { s: tube(92, 21, 0.8) + p(`M${x + 34} ${y - 12}h16v24h-16z`, shade(c, -0.16)) + brake(x + 90, 24) + collar(38), tip: { x: x + 114, y } };
    case 'twin': { const up = gunArt('long', x - 4, y - 8, c, a), lo = gunArt('long', x, y + 6, c, a); return { s: up.s + lo.s, tip: { x: x + 108, y } }; }
    case 'autocannon': return { s: tube(74, 7, 0.9) + line(`M${x + 14} ${y}H${x + 60}`, '#1c1815', 3, 'stroke-dasharray="3 4"') + p(`M${x + 72} ${y - 5}l11 -2v14l-11 -2z`, shade(c, -0.4)) + p(`M${x + 2} ${y - 14}h18v10h-18z`, a) + collar(22), tip: { x: x + 84, y } };
    case 'rockets': {
      let s = g(p('M-6 -20h62v32h-62z', shade(c, -0.18)) + p('M-6 -20h62l-6 -6h-50z', shade(c, 0.24)), `transform="translate(${x} ${y - 14}) rotate(-14)"`);
      for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) s += g(circle(52, -13 + r * 15, 6, '#1c1815') + circle(53, -13 + r * 15, 4.4, a) + p(`M53 ${-17 + r * 15}l9 4.400l-9 4.400z`, shade(a, -0.15)), `transform="translate(${x - i * 0.01} ${y - 14}) rotate(-14) translate(${-i * 14} 0)" opacity="${i ? 0 : 1}"`);
      return { s, tip: { x: x + 62, y: y - 28 } };
    }
    case 'mortar': return { s: g(p('M-14 -11h54v22h-54z', shade(c, -0.1)) + p('M-14 -11h54v5h-54z', shade(c, 0.32)) + p('M38 -14h9v28h-9z', shade(c, -0.28)) + `<ellipse cx="47" cy="0" rx="4.500" ry="12" fill="#1c1815"/>`, `transform="translate(${x} ${y - 4}) rotate(-42)"`) + circle(x, y - 2, 12, shade(c, -0.3)) + circle(x - 1, y - 3, 6, shade(c, 0.1)), tip: { x: x + 36, y: y - 36 } };
    case 'flame': return { s: tube(52, 9, 0.8) + p(`M${x + 48} ${y - 8}l14 3v10l-14 3z`, shade(c, -0.35)) + p(`M${x + 62} ${y - 4}q14 -9 24 -2q-5 1 -7 4q8 0 12 5q-18 4 -29 0z`, '#ff9b32') + p(`M${x + 62} ${y - 2}q9 -4 15 0q-4 1 -5 3q3 1 4 2q-9 2 -14 0z`, '#ffe58a') + p(`M${x - 20} ${y - 26}h26q7 0 7 8t-7 8h-26q-7 0 -7 -8t7 -8z`, a) + line(`M${x + 8} ${y - 12}q16 0 18 8`, '#1c1815', 2.6) + collar(22), tip: { x: x + 66, y } };
    case 'drill': {
      let s = p(`M${x - 4} ${y - 20}h14v40h-14z`, shade(c, -0.3)) + p(`M${x + 10} ${y - 22}L${x + 84} ${y}L${x + 10} ${y + 22}Z`, '#8f959a') + p(`M${x + 10} ${y - 22}L${x + 84} ${y}L${x + 10} ${y - 8}Z`, '#d3d8da');
      for (let i = 0; i < 6; i++) { const k = i / 6, yy = 22 * (1 - k); s += line(`M${r1(x + 12 + k * 74)} ${r1(y - yy + 1)}q6 ${r1(yy)} -3 ${r1(yy * 2 - 2)}`, '#4b5156', 3); }
      return { s, tip: { x: x + 82, y } };
    }
    case 'claw': return { s: line(`M${x - 4} ${y}L${x + 42} ${y - 12}`, shade(c, -0.35), 13, 'stroke-linecap="round"') + line(`M${x - 4} ${y - 1}L${x + 42} ${y - 13}`, shade(c, 0.12), 8, 'stroke-linecap="round"') + circle(x + 44, y - 12, 9, STEEL) + p(`M${x + 44} ${y - 18}C${x + 58} ${y - 44} ${x + 86} ${y - 38} ${x + 88} ${y - 18}C${x + 78} ${y - 30} ${x + 64} ${y - 26} ${x + 58} ${y - 10}Z`, a) + p(`M${x + 46} ${y - 6}C${x + 54} ${y + 20} ${x + 82} ${y + 20} ${x + 88} ${y - 2}C${x + 76} ${y + 6} ${x + 64} ${y + 2} ${x + 58} ${y - 10}Z`, shade(a, -0.22)) + circle(x + 44, y - 13, 4, '#e8e3d6'), tip: { x: x + 88, y: y - 10 } };
  }
};

const camoArt = (look: TankLook, seed: string): string => {
  const rnd = rand(seed + 'camo'), a = hex(look.accent), out: string[] = [];
  switch (look.camo ?? 'none') {
    case 'stripes':
      for (let i = 0; i < 9; i++) { const x = 4 + i * 29 + rnd() * 10, w = 6 + rnd() * 7; out.push(p(`M${r1(x)} 20C${r1(x + 16)} 60 ${r1(x - 18)} 90 ${r1(x + 6)} 160L${r1(x + 6 + w)} 160C${r1(x + w - 12)} 92 ${r1(x + 16 + w)} 60 ${r1(x + w * 0.6)} 20Z`, a, 'opacity=".82"')); }
      break;
    case 'blotch':
      for (let i = 0; i < 17; i++) { const x = rnd() * 260, y = 20 + rnd() * 130, r = 9 + rnd() * 13; out.push(p(`M${r1(x - r)} ${r1(y)}C${r1(x - r)} ${r1(y - r * 1.1)} ${r1(x)} ${r1(y - r * 0.4)} ${r1(x + r * 0.5)} ${r1(y - r * 0.8)}C${r1(x + r * 1.7)} ${r1(y - r * 0.5)} ${r1(x + r)} ${r1(y + r)} ${r1(x)} ${r1(y + r * 0.7)}C${r1(x - r * 0.5)} ${r1(y + r)} ${r1(x - r)} ${r1(y + r * 0.6)} ${r1(x - r)} ${r1(y)}Z`, a, 'opacity=".78"')); }
      break;
    case 'splinter':
      for (let i = 0; i < 13; i++) { const x = i * 22 + rnd() * 14 - 10, y = 18 + rnd() * 90; out.push(p(`M${r1(x)} ${r1(y)}L${r1(x + 24 + rnd() * 16)} ${r1(y + 8 + rnd() * 16)}L${r1(x + 12 + rnd() * 12)} ${r1(y + 34 + rnd() * 24)}L${r1(x - 8)} ${r1(y + 22 + rnd() * 10)}Z`, i % 3 ? a : shade(a, -0.35), 'opacity=".85"')); }
      break;
    case 'primer': // peinture d'apprêt inachevée : bas encore gris plastique
      out.push(p('M-10 118C40 104 70 132 120 116S200 108 290 126V200H-10Z', '#9aa1a3', 'opacity=".9"'), line('M-10 118C40 104 70 132 120 116S200 108 290 126', '#c9cecf', 2, 'opacity=".7"'));
      break;
    case 'rust':
      for (let i = 0; i < 20; i++) { const x = rnd() * 260, y = 30 + rnd() * 120, r = 3 + rnd() * 8; out.push(circle(x, y, r, i % 2 ? '#8a4a22' : '#a9622c', 'opacity=".75"'), p(`M${r1(x - r * 0.5)} ${r1(y)}h${r1(r)}l-${r1(r * 0.3)} ${r1(14 + rnd() * 16)}h-${r1(r * 0.3)}z`, '#7a3f1c', 'opacity=".4"')); }
      break;
    case 'bare':
      out.push(line('M30 60V160M96 60V160M168 60V160M224 60V160', '#7d8486', 1, 'opacity=".7"'));
      break;
    case 'none':
  }
  return out.join('');
};

/** Décalcomanies fictives. */
const DECALS: ((c: string) => string)[] = [
  (c) => p('M0 -9L9 7H-9Z', '#f4f0e4') + p('M0 -3.500L4 4H-4Z', c),
  (c) => circle(0, 0, 8.5, '#f4f0e4') + circle(0, 0, 5.4, c) + circle(0, 0, 2.4, '#f4f0e4'),
  () => p('M2 -10L-7 2H-1L-3 10L7 -3H1Z', '#ffcf3d', 'stroke="#1c1815" stroke-width="1"'),
  (c) => p('M-8 -8H8V8H-8Z', '#f4f0e4') + p('M-8 -8H0V0H-8ZM0 0H8V8H0Z', c),
  () => p('M-10 0Q-3 -8 5 -1L10 -6V7L5 2Q-3 9 -10 0Z', '#f4f0e4', 'stroke="#1c1815" stroke-width=".8"') + circle(-4.5, -1, 1.5, '#1c1815'),
  () => p('M-9 6L-5 -7L0 0L5 -7L9 6Z', '#e9a91f', 'stroke="#1c1815" stroke-width="1"'),
  (c) => p('M-9 -6H9L0 9Z', '#f4f0e4') + p('M-5.500 -4H5.500L0 5.500Z', c),
];

export interface TankDrawing { markup: string; muzzle: Pt; hit: Pt }

/** Dessine un tank complet. `muzzle` et `hit` sont en fractions de la boîte (canon vers la droite). */
export function drawTank(look: TankLook, seed: string, uid: string, flip = false): TankDrawing {
  const bare = look.camo === 'bare';
  const c = bare ? mix('#9aa1a3', hex(look.paint), 0.18) : hex(look.paint);
  const a = hex(look.accent);
  const h = HULLS[look.hull](c), t = TURRETS[look.turret](c, a);
  const m = look.turret === 'none' ? h.front : h.mount;
  const gp = { x: m.x + t.gun.x, y: m.y + t.gun.y };
  const gun = gunArt(look.gun, gp.x, gp.y, c, a);
  const extras = new Set(look.extras ?? []);
  const id = (n: string): string => `t${uid}${n}`;
  const grad = (n: string, base: string): string => `<linearGradient id="${id(n)}" x1="0" y1="0" x2=".25" y2="1"><stop offset="0" stop-color="${shade(base, 0.24)}"/><stop offset=".45" stop-color="${base}"/><stop offset="1" stop-color="${shade(base, -0.38)}"/></linearGradient>`;
  const defs = `<defs>${grad('h', c)}${grad('t', shade(c, 0.05))}<linearGradient id="${id('d')}" x1="0" y1="0" x2="0" y2="1"><stop offset=".4" stop-color="#b8a27a" stop-opacity="0"/><stop offset="1" stop-color="#b8a27a" stop-opacity=".75"/></linearGradient><clipPath id="${id('c')}"><path d="${h.body}"/>${h.lower ? `<path d="${h.lower}"/>` : ''}<path d="${t.body || 'M0 0'}" transform="translate(${m.x} ${m.y})"/></clipPath></defs>`;

  // ── châssis ──
  const rivets = h.rivets.map(([x0, y0, x1, y1, n]) => Array.from({ length: n }, (_, i) => circle(x0 + ((x1 - x0) * i) / (n - 1), y0 + ((y1 - y0) * i) / (n - 1), 1.7, shade(c, 0.12), `stroke="${shade(c, -0.45)}" stroke-width=".7"`)).join('')).join('');
  const [sx, sy, sw, sh] = h.side;
  const panels = line(`M${sx + sw * 0.35} ${sy}v${sh}M${sx + sw * 0.72} ${sy}v${sh}`, shade(c, -0.36), 1.2, 'opacity=".8"') + (h.spring ? line(h.spring, shade(c, -0.34), 1.4) + line(h.spring, shade(c, 0.35), 0.8, 'transform="translate(-1.4 0)"') : '');
  let hull = p(h.body, `url(#${id('h')})`) + (h.lower ? p(h.lower, shade(c, -0.12)) : '');
  const turret = t.body ? at(m.x, m.y, p(t.body, `url(#${id('t')})`)) : '';
  const twin = t.gun2 ? gunArt(look.gun === 'huge' ? 'short' : look.gun, m.x + t.gun2.x, m.y + t.gun2.y, c, a) : null;
  hull += p(h.deck, shade(c, 0.3)) + panels + rivets + (h.over ?? '');

  // ── accessoires ──
  let back = '', front = '';
  if (extras.has('chimney')) back += p(`M${h.rear.x + 4} ${h.rear.y - 2}v-34h12v32z`, shade(c, -0.4)) + p(`M${h.rear.x + 1} ${h.rear.y - 40}h18v7h-18z`, shade(c, -0.2)) + circle(h.rear.x + 6, h.rear.y - 52, 7, '#c9c3b6', 'opacity=".5"') + circle(h.rear.x - 4, h.rear.y - 64, 9, '#c9c3b6', 'opacity=".32"');
  if (extras.has('jerrycans')) back += [0, 15].map((dx) => p(`M${h.rear.x - 6 + dx} ${h.rear.y - 20}h12v20h-12z`, shade(a, -0.05)) + line(`M${h.rear.x - 4 + dx} ${h.rear.y - 17}l8 14m0 -14l-8 14`, shade(a, -0.45), 1.3) + p(`M${h.rear.x - 3 + dx} ${h.rear.y - 24}h7v4h-7z`, shade(a, -0.35))).join('');
  if (extras.has('tarp')) back += p(`M${h.rear.x - 8} ${h.rear.y - 3}q0 -15 14 -15h22q12 0 12 14l-2 6h-44z`, '#8a7a55') + line(`M${h.rear.x + 6} ${h.rear.y - 18}v20M${h.rear.x + 24} ${h.rear.y - 18}v18`, '#4d4028', 2.6) + line(`M${h.rear.x - 2} ${h.rear.y - 12}q14 -5 38 -1`, '#c2b184', 1.6);
  if (extras.has('sprue')) back += line(`M${h.rear.x + 20} ${h.rear.y - 2}v-26h46v14`, '#555a5e', 6.4, 'stroke-linejoin="round"') + line(`M${h.rear.x + 20} ${h.rear.y - 2}v-26h46v14`, '#a9b0b2', 4.4, 'stroke-linejoin="round"') + line(`M${h.rear.x + 42} ${h.rear.y - 28}v10`, '#a9b0b2', 3.4);
  if (extras.has('antenna')) back += line(`M${m.x - 34} ${m.y - 20}C${m.x - 40} ${m.y - 60} ${m.x - 52} ${Math.max(6, m.y - 88)} ${m.x - 66} ${Math.max(2, m.y - 104)}`, '#26221e', 1.5) + p(`M${m.x - 38} ${m.y - 24}h8v8h-8z`, STEEL);
  if (extras.has('flag')) back += line(`M${h.rear.x + 10} ${h.rear.y}V${h.rear.y - 72}`, '#3a332b', 2.6) + p(`M${h.rear.x + 9} ${h.rear.y - 72}q-14 -5 -22 1t-20 0v24q12 6 20 0t22 -1z`, a, 'stroke="#1c1815" stroke-width=".8"');
  if (extras.has('skirts') && look.hull !== 'legs' && look.hull !== 'cart') { const y = 136; front += p(`M${sx - 24} ${y}h${sw + 96}l-6 22h-${sw + 86}z`, shade(c, -0.04)) + p(`M${sx - 24} ${y}h${sw + 96}v3.500h-${sw + 96}z`, shade(c, 0.32)) + line([0.18, 0.38, 0.58, 0.78].map((k) => `M${r1(sx - 24 + (sw + 92) * k)} ${y}v22`).join(''), shade(c, -0.45), 1.6) + [0.09, 0.28, 0.48, 0.68, 0.88].map((k) => circle(sx - 24 + (sw + 92) * k, y + 9, 2, shade(c, -0.4))).join(''); }
  if (extras.has('tools')) front += line(`M${sx + 6} ${sy + 5}h44`, '#a5713a', 3.4, 'stroke-linecap="round"') + p(`M${sx + 48} ${sy}h10q5 5 0 10h-10z`, '#5c6365') + line(`M${sx + 14} ${sy + 14}h34`, '#8f959a', 3, 'stroke-linecap="round"') + circle(sx + 50, sy + 14, 4, 'none', 'stroke="#8f959a" stroke-width="2.6"');
  if (extras.has('putty')) front += [[0.1, 0.1, 8], [0.55, 0.7, 10], [0.9, 0.2, 7]].map(([kx, ky, r]) => `<ellipse cx="${r1(sx + sw * (kx ?? 0))}" cy="${r1(sy + sh * (ky ?? 0))}" rx="${r}" ry="${r1((r ?? 0) * 0.62)}" fill="#b7bd9a"/>`).join('');
  if (extras.has('spikes')) front += [0, 12, 24].map((d) => p(`M${h.nose.x - 8 - d * 0.55} ${h.nose.y - d - 4}l24 -1l-22 -7z`, '#c9c3b6', 'stroke="#4b443b" stroke-width="1"')).join('');
  if (extras.has('lights')) front += circle(h.nose.x - 16, h.nose.y - 22, 6.4, '#4b443b') + circle(h.nose.x - 14.6, h.nose.y - 22, 4.6, '#fff1b0') + circle(h.nose.x - 15.6, h.nose.y - 23, 1.8, '#fff');
  if (extras.has('plow')) {
    const x = h.nose.x + 8, y = Math.min(h.nose.y - 12, 132);
    front += line(`M${h.nose.x - 44} 158L${x + 8} 152M${h.nose.x - 40} 168L${x + 10} 172`, '#1c1815', 8, 'stroke-linecap="round"') + line(`M${h.nose.x - 44} 157L${x + 8} 151M${h.nose.x - 40} 167L${x + 10} 171`, STEEL, 5, 'stroke-linecap="round"');
    front += p(`M${x} ${y}L${x + 20} ${y - 5}Q${x + 8} ${(y + 184) / 2} ${x + 34} 184L${x + 12} 186Q${x - 12} ${(y + 184) / 2} ${x} ${y}Z`, a) + p(`M${x + 20} ${y - 5}Q${x + 8} ${(y + 184) / 2} ${x + 34} 184L${x + 38} 180Q${x + 16} ${(y + 180) / 2} ${x + 25} ${y - 3}Z`, shade(a, 0.45)) + [0.25, 0.5, 0.75].map((k) => circle(x + 5 - 6 * Math.sin(k * 3.1), y + (184 - y) * k, 2, shade(a, -0.45))).join('');
  }

  const camo = g(camoArt(look, seed), `clip-path="url(#${id('c')})"`);
  const decal = t.decal.x > -900 ? at(m.x + t.decal.x, m.y + t.decal.y, pick(DECALS, hash(seed))(a), 'skewX(-4) scale(1.05)') : at(sx + sw * 0.5, sy + sh * 0.55, pick(DECALS, hash(seed))(a), 'scale(.95)');
  const dust = g(p(h.body, `url(#${id('d')})`) + (h.lower ? p(h.lower, `url(#${id('d')})`) : ''), 'opacity=".6"');
  const seam = t.body ? `<ellipse cx="${m.x}" cy="${m.y + 2}" rx="44" ry="4.500" fill="#100c08" opacity=".45"/>` : '';
  const spareTrack = seeded(seed) ? line(`M${m.x - 30} ${m.y - 6}h24`, '#4d443a', 9, 'stroke-dasharray="5 2.5"') : '';

  // Le retournement se fait SOUS le filtre : un éclairage appliqué dans un repère en miroir vire au noir.
  const markup = defs + g(g(
    h.far + back + hull + seam + (look.turret === 'none' ? gun.s : '') + turret + camo + dust +
    (look.turret === 'none' ? '' : gun.s) + (twin?.s ?? '') + at(m.x, m.y, p(t.deck || 'M0 0', shade(c, 0.32)) + t.extra) + (t.body && look.turret !== 'twin' ? spareTrack : '') + h.gear + (h.lower ? g(p(h.lower, `url(#${id('h')})`) + p(h.lower, `url(#${id('d')})`, 'opacity=".5"'), '') : '') + front + decal,
    flip ? `transform="translate(${TANK_BOX.w} 0) scale(-1 1)"` : ''),
    'filter="url(#am-kit)"',
  );
  return { markup, muzzle: { x: Math.min(1, gun.tip.x / TANK_BOX.w), y: gun.tip.y / TANK_BOX.h }, hit: { x: (h.nose.x - 26) / TANK_BOX.w, y: (h.nose.y - 30) / TANK_BOX.h } };
}
const seeded = (s: string): boolean => hash(s) % 3 === 0;

/** Socle de gravier et ombre portée, dessinés à part pour rester sous l'animation du tank. */
export function groundArt(seed: string, flip = false): string {
  const rnd = rand(seed + 'ground');
  let s = `<ellipse cx="136" cy="188" rx="146" ry="15" fill="#0a0603" opacity=".5" filter="url(#am-soft)"/>`;
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, k = Math.sqrt(rnd());
    const x = 134 + Math.cos(a) * k * 142, y = 190 + Math.sin(a) * k * 10, r = 2 + rnd() * 3.4;
    s += `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(r)}" ry="${r1(r * 0.66)}" fill="${pick(['#8f8168', '#a89878', '#6f6250', '#bcae90', '#57503f'], Math.floor(rnd() * 5))}"/>`;
  }
  return flip ? g(s, `transform="translate(${TANK_BOX.w} 0) scale(-1 1)"`) : s;
}
