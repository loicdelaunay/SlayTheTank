import { ENEMIES } from '@angle-mort/engine';
import type { I18n } from '../i18n/index.ts';

const rank = (id: string): number => Number(id.replace(/\D/g, '')) || 0;
/**
 * Nom affiché d'un ennemi : « Moustique », ou « Moustique A » s'il en est passé plusieurs dans ce combat. La lettre
 * suit l'ordre d'arrivée, jamais la place : un renfort posé au milieu ne renomme personne.
 */
export function enemyName(defs: Readonly<Record<string, string>>, id: string, l: I18n['l']): string {
  const def = defs[id];
  if (!def) return '';
  const same = Object.keys(defs).filter((k) => defs[k] === def).sort((a, b) => rank(a) - rank(b)), base = l(ENEMIES[def]?.name);
  return same.length > 1 ? `${base} ${String.fromCharCode(65 + same.indexOf(id))}` : base;
}
/** Nom de l'action annoncée ou exécutée. */
export const moveName = (def: string | undefined, move: string, l: I18n['l']): string => l(ENEMIES[def ?? '']?.moves.find((m) => m.id === move)?.name);
