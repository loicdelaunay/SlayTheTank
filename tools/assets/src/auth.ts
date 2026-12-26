import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { UserError } from './errors.ts';
import { send, type Sleep } from './http.ts';
import { num, str } from './json.ts';

export interface ServiceKey { projectId: string; email: string; keyId: string; privateKey: KeyObject }

const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

/** Lit GCP_SA_KEY_B64 : le fichier JSON du compte de service, en base64. Aucun message ne reprend son contenu. */
export function readServiceKey(raw: string | undefined): ServiceKey {
  const value = raw?.trim();
  if (!value) throw new UserError('Variable GCP_SA_KEY_B64 absente. Elle doit contenir le fichier JSON de la clé de service encodé en base64 (voir docs/IMAGES.md § 1).');
  let json: unknown;
  try {
    json = JSON.parse(value.startsWith('{') ? value : Buffer.from(value, 'base64').toString('utf8'));
  } catch {
    throw new UserError('GCP_SA_KEY_B64 est illisible : ce n’est pas un fichier JSON encodé en base64. Recopiez la valeur entière, sans coupure (docs/IMAGES.md § 1).');
  }
  const projectId = str(json, 'project_id'), email = str(json, 'client_email'), pem = str(json, 'private_key');
  if (str(json, 'type') !== 'service_account' || !projectId || !email || !pem) {
    throw new UserError('GCP_SA_KEY_B64 est lisible mais ce n’est pas une clé de compte de service (champs type, project_id, client_email ou private_key manquants).');
  }
  try {
    return { projectId, email, keyId: str(json, 'private_key_id') ?? '', privateKey: createPrivateKey(pem) };
  } catch {
    throw new UserError('La clé privée contenue dans GCP_SA_KEY_B64 est abîmée. Régénérez une clé et recopiez-la en entier.');
  }
}

const b64url = (v: object): string => Buffer.from(JSON.stringify(v)).toString('base64url');

export function signJwt(key: ServiceKey, audience: string, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000);
  const head = b64url({ alg: 'RS256', typ: 'JWT', ...(key.keyId && { kid: key.keyId }) });
  const body = b64url({ iss: key.email, scope: SCOPE, aud: audience, iat, exp: iat + 3600 });
  return `${head}.${body}.${sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key.privateKey).toString('base64url')}`;
}

/** Jeton OAuth, gardé en mémoire et renouvelé deux minutes avant sa fin. */
export class TokenSource {
  readonly #key: ServiceKey;
  readonly #url: string;
  readonly #audience: string;
  readonly #sleep: Sleep;
  #token: { value: string; until: number } | null = null;
  #pending: Promise<string> | null = null;

  constructor(key: ServiceKey, url: string, audience: string, sleep: Sleep) {
    this.#key = key; this.#url = url; this.#audience = audience; this.#sleep = sleep;
  }
  get(): Promise<string> {
    if (this.#token && Date.now() < this.#token.until) return Promise.resolve(this.#token.value);
    this.#pending ??= this.#fetch().finally(() => { this.#pending = null; });
    return this.#pending;
  }
  /** À appeler après un 401 : le prochain get() redemande un jeton. */
  drop(): void { this.#token = null; }

  async #fetch(): Promise<string> {
    const res = await send(this.#url, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signJwt(this.#key, this.#audience, Date.now()) }).toString(),
    }, this.#sleep);
    const body: unknown = await res.json();
    const value = str(body, 'access_token');
    if (!value) throw new Error('réponse de Google sans jeton d’accès');
    this.#token = { value, until: Date.now() + Math.max(30, (num(body, 'expires_in') ?? 3600) - 120) * 1000 };
    return value;
  }
}
