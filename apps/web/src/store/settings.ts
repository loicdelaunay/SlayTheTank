import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Lang } from '@angle-mort/engine';

export type AnimSpeed = 1 | 2 | 4;
export type TextSize = 's' | 'm' | 'l';
/** Même échelle que --ts dans base.css. */
export const TEXT_SCALE: Record<TextSize, number> = { s: 0.92, m: 1, l: 1.16 };
export interface Settings {
  lang: Lang;
  master: number; music: number; sfx: number; muted: boolean;
  speed: AnimSpeed;
  /** null : suit le réglage du système. */
  reduceMotion: boolean | null;
  textSize: TextSize;
  confirmEnd: boolean;
  /** Voir le curseur des alliés, et leur montrer le sien. */
  cursors: boolean;
  seenHelp: boolean;
  /** Bulles du premier combat. null : montrées aux comptes qui débutent. */
  tips: boolean | null;
  /** Bulles déjà lues, par compte. */
  tipsSeen: Record<string, string[]>;
  set: (p: Partial<Omit<Settings, 'set'>>) => void;
}

const browserLang = (): Lang => (typeof navigator !== 'undefined' && !navigator.language.toLowerCase().startsWith('fr') ? 'en' : 'fr');

export const useSettings = create<Settings>()(persist(
  (set) => ({
    lang: browserLang(), master: 0.8, music: 0.6, sfx: 0.8, muted: false, speed: 1, reduceMotion: null, textSize: 'm', confirmEnd: true, cursors: true, seenHelp: false, tips: null, tipsSeen: {},
    set: (p) => set(p),
  }),
  { name: 'angle-mort', version: 1, partialize: ({ set: _set, ...rest }) => rest },
));

const NONE: string[] = [];
export const tipsSeen = (s: Pick<Settings, 'tipsSeen'>, player: string): string[] => s.tipsSeen[player] ?? NONE;
/** Sans choix exprimé, seul un compte qui n'a encore ouvert aucune difficulté reçoit les bulles. */
export const tipsOn = (tips: boolean | null, unlocked: Partial<Record<string, number>> | undefined): boolean => tips ?? !Object.values(unlocked ?? {}).some((n) => (n ?? 0) > 0);

export const motionReduced = (): boolean =>
  useSettings.getState().reduceMotion ?? (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
