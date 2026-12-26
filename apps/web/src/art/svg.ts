/** Petits assembleurs de SVG en chaînes : tout l'art provisoire est composé ici, sans dépendance. */

const HEX = /^#[0-9a-f]{6}$/i;

/** Couleur sûre : tout ce qui n'est pas un hexadécimal complet devient un gris plastique. */
export const hex = (c: string): string => (HEX.test(c) ? c : '#9aa1a3');

const channels = (c: string): [number, number, number] => {
  const n = parseInt(hex(c).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const mix = (a: string, b: string, k: number): string => {
  const x = channels(a), y = channels(b);
  return '#' + x.map((v, i) => Math.round(v + ((y[i] ?? 0) - v) * k).toString(16).padStart(2, '0')).join('');
};
/** k > 0 éclaircit vers un blanc chaud, k < 0 assombrit vers un brun-noir. */
export const shade = (c: string, k: number): string => (k >= 0 ? mix(c, '#fff4dc', k) : mix(c, '#14100c', -k));

export const p = (d: string, fill: string, extra = ''): string => `<path d="${d}" fill="${fill}" ${extra}/>`;
export const line = (d: string, stroke: string, w: number, extra = ''): string =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" ${extra}/>`;
export const circle = (x: number, y: number, r: number, fill: string, extra = ''): string =>
  `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(r)}" fill="${fill}" ${extra}/>`;
export const g = (inner: string, attrs: string): string => `<g ${attrs}>${inner}</g>`;
export const at = (x: number, y: number, inner: string, more = ''): string => g(inner, `transform="translate(${r1(x)} ${r1(y)}) ${more}"`);

export const r1 = (n: number): number => Math.round(n * 10) / 10;

/** Hachage stable (FNV-1a) d'un identifiant : sert à varier les dessins sans hasard. */
export const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** Suite pseudo-aléatoire stable pour l'art uniquement. */
export const rand = (seed: string | number): (() => number) => {
  let a = typeof seed === 'number' ? seed : hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
export const pick = <T>(xs: readonly T[], n: number): T => xs[((n % xs.length) + xs.length) % xs.length] as T;

/** Étoile irrégulière d'impact. */
export const burst = (cx: number, cy: number, r: number, n: number, seed: number, inner = 0.45): string => {
  const rnd = rand(seed);
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2;
    const k = i % 2 ? inner : 0.75 + rnd() * 0.45;
    d += `${i ? 'L' : 'M'}${r1(cx + Math.cos(a) * r * k)} ${r1(cy + Math.sin(a) * r * k)}`;
  }
  return d + 'Z';
};
export const explosion = (cx: number, cy: number, r: number, seed = 3): string =>
  p(burst(cx, cy, r, 13, seed), '#ff9b32') + p(burst(cx, cy, r * 0.72, 12, seed + 1), '#ffe58a') + p(burst(cx, cy, r * 0.42, 9, seed + 2), '#fffdf0');
