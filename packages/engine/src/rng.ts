/**
 * Hasard déterministe par flux nommés. Chaque flux est un entier de 32 bits rangé dans `state.rng`,
 * amorcé à la première utilisation depuis la graine texte et le nom du flux (algorithme splitmix32).
 * Tirer dans un flux ne décale jamais les autres.
 */
export interface RngHolder { seed: string; rng: Record<string, number> }

/** Flux prévus ; tout autre nom est accepté (ex. 'reward:2'). */
export type RngStream = 'map' | 'shot' | 'shuffle' | 'ai' | 'reward' | 'shop' | 'event' | 'misc' | (string & {});

/** Empreinte FNV-1a 32 bits, puis brassage. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Entier uniforme sur 32 bits ; avance le flux. */
export function next32(s: RngHolder, stream: RngStream): number {
  const prev = Object.hasOwn(s.rng, stream) ? s.rng[stream]! : hashSeed(`${s.seed}#${stream}`);
  const a = (prev + 0x9e3779b9) >>> 0;
  s.rng[stream] = a;
  let t = a ^ (a >>> 16);
  t = Math.imul(t, 0x21f0aaad);
  t ^= t >>> 15;
  t = Math.imul(t, 0x735a2d97);
  return (t ^ (t >>> 15)) >>> 0;
}

/** Réel dans [0 ; 1[. */
export function float(s: RngHolder, stream: RngStream): number {
  return next32(s, stream) / 0x1_0000_0000;
}

/** Entier uniforme entre `min` et `max` COMPRIS. */
export function int(s: RngHolder, stream: RngStream, min: number, max: number): number {
  if (max <= min) return min;
  return min + Math.floor(float(s, stream) * (max - min + 1));
}

/** Vrai dans `pct` % des cas. Consomme toujours un tirage, même à 0 ou 100, pour garder les flux alignés. */
export function chance(s: RngHolder, stream: RngStream, pct: number): boolean {
  return float(s, stream) * 100 < pct;
}

/** Un élément au hasard, ou undefined si la liste est vide (sans tirage). */
export function pick<T>(s: RngHolder, stream: RngStream, list: readonly T[]): T | undefined {
  return list.length === 0 ? undefined : list[int(s, stream, 0, list.length - 1)];
}

/** Copie mélangée (Fisher-Yates). */
export function shuffle<T>(s: RngHolder, stream: RngStream, list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int(s, stream, 0, i);
    const a = out[i]!;
    out[i] = out[j]!;
    out[j] = a;
  }
  return out;
}

/** Tirage pondéré ; les poids nuls ou négatifs sont exclus. undefined si rien n'est tirable. */
export function weighted<T>(s: RngHolder, stream: RngStream, list: readonly T[], weight: (item: T) => number): T | undefined {
  let total = 0;
  for (const item of list) total += Math.max(0, weight(item));
  if (total <= 0) return undefined;
  let r = float(s, stream) * total;
  let last: T | undefined;
  for (const item of list) {
    const w = Math.max(0, weight(item));
    if (w <= 0) continue;
    last = item;
    r -= w;
    if (r < 0) return item;
  }
  return last;
}
