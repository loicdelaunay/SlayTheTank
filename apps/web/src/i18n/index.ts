import { useMemo } from 'react';
import type { L10n, Lang } from '@angle-mort/engine';
import { useSettings } from '../store/settings.ts';
import { DICT } from './dict.ts';

export type Key = keyof typeof DICT;
export type Params = Record<string, string | number>;

const PLURAL = /\{(\w+)\|((?:[^|{}]|\{\w+\})*)\|((?:[^{}]|\{\w+\})*)\}/g;
/** `{n}` est remplacé ; `{n|carte|cartes}` choisit la forme selon n (pluriel français dès 2, anglais sauf 1). */
export function format(text: string, lang: Lang, params: Params = {}): string {
  return text
    .replace(PLURAL, (_, name: string, one: string, many: string) => { const n = Math.abs(Number(params[name])); return (lang === 'fr' ? n < 2 : n === 1) ? one : many; })
    .replace(/\{(\w+)\}/g, (whole, name: string) => { const v = params[name]; return v === undefined ? whole : String(v); });
}
export const translate = (lang: Lang, key: Key, params?: Params): string => format(DICT[key][lang], lang, params);
export const isKey = (k: string): k is Key => k in DICT;

export interface I18n { lang: Lang; t: (key: Key, params?: Params) => string; l: (text: L10n | undefined) => string }
export function useI18n(): I18n {
  const lang = useSettings((s) => s.lang);
  return useMemo(() => ({ lang, t: (key, params) => translate(lang, key, params), l: (text) => text?.[lang] ?? '' }), [lang]);
}
/** Les actes s'écrivent en chiffres romains partout. */
export const roman = (act: number): string => ['', 'I', 'II', 'III'][act] ?? String(act);
/** Texte d'un code d'erreur du serveur ou du moteur, avec un repli générique. */
export function errorText(lang: Lang, code: string): string {
  const key = `err.${code}`;
  return translate(lang, isKey(key) ? key : 'err.server-error');
}
