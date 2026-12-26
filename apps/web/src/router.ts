import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const notify = (): void => listeners.forEach((f) => f());
if (typeof addEventListener !== 'undefined') addEventListener('popstate', notify);

export function go(path: string, o: { replace?: boolean } = {}): void {
  if (path === location.pathname + location.search) return;
  if (o.replace) history.replaceState(null, '', path); else history.pushState(null, '', path);
  scrollTo(0, 0);
  notify();
}
export const usePath = (): string => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => location.pathname);
export const query = (key: string): string | null => new URLSearchParams(location.search).get(key);

const CODE = /^\/j\/([a-z0-9]{4,10})\/?$/i;
export const lobbyCode = (path: string): string | null => CODE.exec(path)?.[1]?.toUpperCase() ?? null;
