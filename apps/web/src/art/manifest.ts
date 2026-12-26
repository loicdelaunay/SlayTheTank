/**
 * Manifeste des images et musiques générées (/assets/manifest.json). Une entrée présente remplace
 * automatiquement le visuel provisoire ; un manifeste absent ou illisible n'est pas une erreur.
 */
import { useSyncExternalStore } from 'react';
import { url } from '../base.ts';

export interface AssetImage { src: string; w: number; h: number }
export interface AssetTrack { src: string; loopStart?: number; loopEnd?: number }
interface Manifest { images: Record<string, AssetImage>; music: Record<string, AssetTrack> }

let manifest: Manifest = { images: {}, music: {} };
const listeners = new Set<() => void>();

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseManifest(raw: unknown): Manifest {
  const out: Manifest = { images: {}, music: {} };
  if (!isRecord(raw)) return out;
  if (isRecord(raw.images)) for (const [id, v] of Object.entries(raw.images)) {
    if (isRecord(v) && typeof v.src === 'string') out.images[id] = { src: url(v.src), w: Number(v.w) || 1024, h: Number(v.h) || 1024 };
  }
  if (isRecord(raw.music)) for (const [id, v] of Object.entries(raw.music)) {
    if (isRecord(v) && typeof v.src === 'string') out.music[id] = { src: url(v.src), ...(typeof v.loopStart === 'number' && { loopStart: v.loopStart }), ...(typeof v.loopEnd === 'number' && { loopEnd: v.loopEnd }) };
  }
  return out;
}

export async function loadManifest(): Promise<void> {
  try {
    const r = await fetch(url('/assets/manifest.json'), { cache: 'no-cache' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
    manifest = parseManifest(await r.json());
    listeners.forEach((f) => f());
  } catch { /* pas de manifeste : on garde les visuels provisoires */ }
}

export const assetImage = (id: string): AssetImage | undefined => manifest.images[id];
export const assetTrack = (id: string): AssetTrack | undefined => manifest.music[id];

/** À placer à la racine : redessine quand le manifeste arrive. */
export const useManifest = (): Manifest =>
  useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => manifest);
