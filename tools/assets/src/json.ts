/** Lecture prudente de JSON venu de l'extérieur, sans `any`. */
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function at(v: unknown, ...path: (string | number)[]): unknown {
  let cur = v;
  for (const p of path) {
    if (Array.isArray(cur) && typeof p === 'number') cur = cur[p];
    else if (isRecord(cur) && typeof p === 'string') cur = cur[p];
    else return undefined;
  }
  return cur;
}
export const str = (v: unknown, ...path: (string | number)[]): string | undefined => {
  const x = at(v, ...path);
  return typeof x === 'string' ? x : undefined;
};
/** Nombre, ou texte numérique (les entiers 64 bits de Google arrivent en texte). */
export const num = (v: unknown, ...path: (string | number)[]): number | undefined => {
  const x = at(v, ...path), n = typeof x === 'string' && x.trim() !== '' ? Number(x) : x;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};
export const list = (v: unknown, ...path: (string | number)[]): unknown[] => {
  const x = at(v, ...path);
  return Array.isArray(x) ? x : [];
};
