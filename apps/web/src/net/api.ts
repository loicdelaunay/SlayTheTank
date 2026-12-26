import type { ApiError, Collection, ErrorCode, HistoryRun, Lang, Me, PublicLobby, Visibility } from '@angle-mort/server/protocol';
import type { TankId } from '@angle-mort/engine';
import { url } from '../base.ts';

export type { Collection, HistoryRun, Me, PublicLobby };
/** `network` : le serveur n'a pas répondu. */
export type ClientError = ErrorCode | 'network';

export class ApiFailure extends Error {
  readonly code: ClientError;
  constructor(code: ClientError) { super(code); this.name = 'ApiFailure'; this.code = code; }
}
export const errorCode = (e: unknown): ClientError => (e instanceof ApiFailure ? e.code : 'network');

async function call<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url(`/api${path}`), {
      method, credentials: 'same-origin',
      headers: { accept: 'application/json', ...(method !== 'GET' && { 'x-am': '1' }), ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch { throw new ApiFailure('network'); }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new ApiFailure((json as ApiError | null)?.error ?? (res.status === 429 ? 'rate-limited' : 'server-error'));
  if (json === null) throw new ApiFailure('server-error');
  return json as T;
}

export const api = {
  me: () => call<{ me: Me | null }>('GET', '/me'),
  register: (b: { email: string; password: string; name: string; lang: Lang; acceptTerms: true }) => call<{ me: Me }>('POST', '/auth/register', b),
  login: (b: { email: string; password: string }) => call<{ me: Me }>('POST', '/auth/login', b),
  logout: () => call<{ ok: true }>('POST', '/auth/logout', {}),
  verify: (token: string) => call<{ me: Me }>('POST', '/auth/verify', { token }),
  resend: () => call<{ ok: true }>('POST', '/auth/resend', {}),
  forgot: (email: string) => call<{ ok: true }>('POST', '/auth/forgot', { email }),
  reset: (token: string, password: string) => call<{ me: Me }>('POST', '/auth/reset', { token, password }),
  patchMe: (b: { name?: string; lang?: Lang; password?: { current: string; next: string } }) => call<{ me: Me }>('PATCH', '/me', b),
  exportMe: () => call<unknown>('GET', '/me/export'),
  deleteMe: (password: string) => call<{ ok: true }>('DELETE', '/me', { password }),
  history: (before?: string) => call<{ runs: HistoryRun[] }>('GET', `/me/history${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  collection: () => call<Collection>('GET', '/me/collection'),
  lobbies: () => call<{ lobbies: PublicLobby[] }>('GET', '/lobbies'),
  createLobby: (b: { visibility: Visibility; difficulty: number; maxPlayers: number; tank: TankId }) => call<{ code: string }>('POST', '/lobbies', b),
  joinLobby: (code: string, tank?: TankId) => call<{ code: string }>('POST', `/lobbies/${encodeURIComponent(code)}/join`, tank ? { tank } : {}),
};
