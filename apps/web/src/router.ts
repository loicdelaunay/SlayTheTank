import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = (): void => listeners.forEach((f) => f());
if (typeof addEventListener !== 'undefined') { addEventListener('popstate', notify); addEventListener('hashchange', notify); }

export function go(path: string, o: { replace?: boolean } = {}): void {
  if (path === location.pathname + location.search + location.hash) return;
  if (o.replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  scrollTo(0, 0);
  notify();
}
export const usePath = (): string => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => location.pathname);
export const query = (key: string): string | null => new URLSearchParams(location.search).get(key);

/**
 * Jeton d'un lien reçu par e-mail. Il voyage dans le fragment (#token=), que le navigateur n'envoie jamais au serveur ;
 * l'ancienne forme ?token= des liens déjà partis reste lue.
 */
export const readToken = (loc: Pick<Location, 'hash' | 'search'>): string | null =>
  new URLSearchParams(loc.hash.replace(/^#/, '')).get('token') || new URLSearchParams(loc.search).get('token') || null;
/** Suit l'adresse : un lien collé dans l'onglet déjà ouvert ne change que le fragment, sans recharger la page. */
export const useToken = (): string | null => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => readToken(location));

const CODE = /^\/j\/([a-z0-9]{4,10})\/?$/i;
export const lobbyCode = (path: string): string | null => CODE.exec(path)?.[1]?.toUpperCase() ?? null;
