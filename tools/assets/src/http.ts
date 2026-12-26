import { redact } from './errors.ts';
import { str } from './json.ts';

export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class HttpError extends Error {
  readonly status: number;
  /** Code texte de Google : PERMISSION_DENIED, NOT_FOUND... */
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(redact(`${status}${code ? ` ${code}` : ''} : ${message}`));
    this.status = status;
    this.code = code;
  }
}
/** Coupure (avant, pendant ou après la réponse) ou erreur 5xx sur un appel payant : Google l'a peut-être exécuté, donc facturé. */
export class AmbiguousError extends Error {}

export interface Req {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  timeoutMs?: number;
  /** Appel à ne jamais rejouer sans savoir (création, génération payante). Seul un 429 est réessayé. */
  once?: boolean;
}

const ATTEMPTS = 6;
const RETRIABLE = new Set([408, 429, 500, 502, 503, 504]);
/** Statuts qui ne disent pas si l'appel a été exécuté. Tout autre 4xx est un refus net. */
const unsure = (status: number): boolean => status >= 500 || status === 408 || status === 499;

async function toError(res: Response): Promise<HttpError> {
  const text = await res.text().catch(() => '');
  let code = '', message = text.replace(/\s+/g, ' ').slice(0, 300) || res.statusText;
  try {
    const body: unknown = JSON.parse(text);
    // OAuth répond { error: 'invalid_grant', error_description }, les autres API { error: { status, message } }.
    code = str(body, 'error', 'status') ?? str(body, 'error') ?? '';
    message = str(body, 'error', 'message') ?? str(body, 'error_description') ?? message;
  } catch { /* réponse non JSON : on garde le texte brut */ }
  return new HttpError(res.status, code, message.slice(0, 600));
}

/**
 * Appel HTTP avec reprises. Rend ce que `read` tire d'une réponse 2xx, ou lève HttpError / AmbiguousError.
 * Le corps est lu ici, pas chez l'appelant : une coupure au milieu du corps d'un appel payant est une réponse
 * perdue, pas un refus. Google a déjà fait le travail.
 */
export async function send<T>(url: string, req: Req, sleep: Sleep, read: (res: Response) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let failure: Error, wait = Math.min(30_000, 1000 * 2 ** (attempt - 1));
    try {
      const res = await fetch(url, {
        method: req.method ?? 'GET', headers: req.headers, body: req.body, redirect: 'error',
        signal: AbortSignal.timeout(req.timeoutMs ?? 60_000),
      });
      if (res.ok) return await read(res);
      const err = await toError(res);
      if (req.once && unsure(res.status)) throw new AmbiguousError(err.message);
      if (!RETRIABLE.has(res.status)) throw err;
      const after = Number(res.headers.get('retry-after'));
      if (after > 0) wait = Math.min(120_000, after * 1000);
      failure = err;
    } catch (e) {
      if (e instanceof HttpError || e instanceof AmbiguousError) throw e;
      const cause = e instanceof Error && e.cause instanceof Error ? ` (${e.cause.message})` : '';
      const text = redact(`${e instanceof Error ? e.message : String(e)}${cause}`);
      if (req.once) throw new AmbiguousError(`connexion interrompue : ${text}`);
      failure = new Error(`échange impossible avec ${new URL(url).host} : ${text}`);
    }
    if (attempt >= ATTEMPTS) throw failure;
    await sleep(wait);
  }
}
