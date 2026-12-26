import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '@angle-mort/engine';

export type AnimSpeed = 1 | 2 | 4;
export type TextSize = 's' | 'm' | 'l';
export interface Settings {
  lang: Lang;
  master: number; music: number; sfx: number; muted: boolean;
  speed: AnimSpeed;
  /** null : suit le réglage du système. */
  reduceMotion: boolean | null;
  textSize: TextSize;
  confirmEnd: boolean;
  seenHelp: boolean;
  set: (p: Partial<Omit<Settings, 'set'>>) => void;
}

const browserLang = (): Lang => (typeof navigator !== 'undefined' && !navigator.language.toLowerCase().startsWith('fr') ? 'en' : 'fr');

export const useSettings = create<Settings>()(persist(
  (set) => ({
    lang: browserLang(), master: 0.8, music: 0.6, sfx: 0.8, muted: false, speed: 1, reduceMotion: null, textSize: 'm', confirmEnd: true, seenHelp: false,
    set: (p) => set(p),
  }),
  { name: 'angle-mort', version: 1, partialize: ({ set: _set, ...rest }) => rest },
));

export const motionReduced = (): boolean =>
  useSettings.getState().reduceMotion ?? (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
