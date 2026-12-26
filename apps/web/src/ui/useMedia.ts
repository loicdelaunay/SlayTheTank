import { useSyncExternalStore } from 'react';

/** Suit une requête média. */
export function useMedia(q: string): boolean {
  return useSyncExternalStore((f) => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(q).matches, () => false);
}
/** Téléphone, debout ou couché : mêmes seuils que les feuilles de style. */
export const PHONE = '(max-width: 700px), (max-height: 500px)';
