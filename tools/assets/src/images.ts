/** Traitement des images : contrôle, détourage, rognage, mise au format WebP. */
import sharp from 'sharp';
import type { FamilySpec } from './style.ts';

/** Sous ce niveau d'opacité (0 à 255), un pixel est du bruit de détourage. */
const FAINT = 24;
interface Box { left: number; top: number; width: number; height: number }

interface Alpha { w: number; h: number; data: Buffer }
async function alphaOf(input: Buffer | string): Promise<Alpha> {
  const { data, info } = await sharp(input).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, data };
}
/** Cadre du sujet. Une ligne ou une colonne qui ne contient que quelques pixels isolés est ignorée. */
function subjectBox({ w, h, data }: Alpha): Box | null {
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if ((data[i] ?? 0) > FAINT) { rows[y]!++; cols[x]!++; }
  const enough = (n: number): boolean => n >= 3;
  const top = rows.findIndex(enough), left = cols.findIndex(enough), bottom = rows.findLastIndex(enough), right = cols.findLastIndex(enough);
  return top < 0 || left < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

export interface Inspection { w: number; h: number; issues: string[]; /** Défaut qui interdit la publication. */ blocking: boolean }
/** Défauts repérables sans regarder l'image. Le reste (texte, mauvais sens, style) se juge sur la planche. */
export async function inspect(input: Buffer | string, spec: FamilySpec): Promise<Inspection> {
  const issues: string[] = [], meta = await sharp(input).metadata(), w = meta.width, h = meta.height;
  let blocking = false;
  const [rw = 1, rh = 1] = spec.aspect.split(':').map(Number);
  if (Math.abs(w / h / (rw / rh) - 1) > 0.05) issues.push(`format ${w}×${h} au lieu de ${spec.aspect}`);
  if (spec.cutout) {
    const a = await alphaOf(input), solid = (x: number, y: number): boolean => (a.data[y * a.w + x] ?? 0) > FAINT;
    const corners = [solid(2, 2), solid(a.w - 3, 2), solid(2, a.h - 3), solid(a.w - 3, a.h - 3)].filter(Boolean).length;
    const box = subjectBox(a);
    if (!box) { issues.push('image vide'); blocking = true; }
    else if (corners >= 2) { issues.push('fond opaque'); blocking = true; }
    else {
      if (box.left <= 1 || box.top <= 1 || box.left + box.width >= a.w - 1 || box.top + box.height >= a.h - 1) issues.push('sujet coupé au bord');
      if (box.width * box.height < 0.15 * a.w * a.h) issues.push('sujet très petit');
    }
  }
  return { w, h, issues, blocking };
}

type Zone = readonly [x: number, y: number, w: number, h: number];
/**
 * Repeint de petites zones (logo sur un pot...) : chaque colonne devient un dégradé entre ce qu'il y a juste au-dessus
 * et juste au-dessous. Sur une étiquette floue, le raccord ne se voit pas, même contre le bord du pot.
 */
async function patchZones(input: Buffer | string, zones: readonly Zone[]): Promise<Buffer> {
  const { data, info: { width, height, channels } } = await sharp(input).raw().toBuffer({ resolveWithObject: true });
  for (const [zx, zy, zw, zh] of zones) {
    const x0 = Math.round(zx * width), y0 = Math.round(zy * height), x1 = Math.min(width, Math.round((zx + zw) * width)), y1 = Math.min(height, Math.round((zy + zh) * height));
    const r = Math.max(1, Math.round((x1 - x0) * 0.06)), edge = (cx: number, y: number, c: number): number => {
      let sum = 0, n = 0;
      for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++) for (let dy = 0; dy < 3; dy++) {
        const yy = Math.min(height - 1, Math.max(0, y < y0 ? y - dy : y + dy));
        sum += data[(yy * width + x) * channels + c] ?? 0; n++;
      }
      return sum / n;
    };
    for (let x = x0; x < x1; x++) {
      const top = [0, 1, 2].map((c) => edge(x, y0 - 1, c)), bottom = [0, 1, 2].map((c) => edge(x, y1, c)), light = (p: number[]): number => (p[0]! + p[1]! + p[2]!) / 3;
      // Un des deux bords touche le bouchon ou l'ombre : on ne garde que l'autre, celui de l'étiquette claire.
      const gap = light(top) - light(bottom), from = gap < -14 ? bottom : top, to = gap > 14 ? top : bottom;
      for (let y = y0; y < y1; y++) for (let c = 0; c < 3; c++) data[(y * width + x) * channels + c] = Math.round(from[c]! + (to[c]! - from[c]!) * (y - y0 + 1) / (y1 - y0 + 1));
    }
  }
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}

export interface Rendered { data: Buffer; w: number; h: number }
/** Image finale : plein cadre recadré au format exact, ou sujet détouré rogné au plus près. */
export async function render(source: Buffer | string, spec: FamilySpec, flip: boolean, patch?: readonly Zone[]): Promise<Rendered> {
  const input = patch?.length ? await patchZones(source, patch) : source;
  const { out } = spec;
  let img = sharp(input).toColourspace('srgb');
  if (spec.cutout) {
    const box = subjectBox(await alphaOf(input));
    if (!box) throw new Error('image vide');
    // Deux étapes : sharp n'enchaîne pas rognage, marge et réduction dans cet ordre en un seul passage.
    let cut = sharp(input).ensureAlpha().extract(box);
    if (out.square) {
      const side = Math.ceil(Math.max(box.width, box.height) * 1.04), dx = side - box.width, dy = side - box.height;
      cut = cut.extend({ left: dx >> 1, right: dx - (dx >> 1), top: dy >> 1, bottom: dy - (dy >> 1), background: { r: 0, g: 0, b: 0, alpha: 0 } });
    }
    img = sharp(await cut.png().toBuffer()).resize({ width: out.w, height: out.h, fit: 'inside', withoutEnlargement: true });
  } else {
    // Un décor non agrandi reste à sa taille plutôt que d'être étiré.
    const meta = await sharp(input).metadata(), k = Math.min(1, meta.width / out.w, meta.height / out.h);
    img = img.resize({ width: Math.round(out.w * k), height: Math.round(out.h * k), fit: 'cover' });
  }
  if (flip) img = img.flop();
  const { data, info } = await img.webp({ quality: out.quality, alphaQuality: 90, effort: 5, smartSubsample: true }).toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
export const thumb = async (input: Buffer | string, width: number, quality = 70): Promise<Buffer> => sharp(input).resize({ width, withoutEnlargement: true }).webp({ quality }).toBuffer();
