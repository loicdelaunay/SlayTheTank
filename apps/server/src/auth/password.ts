import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { AppError } from '../errors.ts';
import { LIMITS } from '../protocol.ts';

const R = 8;
const P = 3;
const KEY_LEN = 32;
export const PASSWORD_MAX = 200;
/** Calculs scrypt simultanés (32 Mo chacun), puis file d'attente bornée. */
const MAX_PARALLEL = 3;
const MAX_QUEUE = 100;

let running = 0;
const queue: (() => void)[] = [];

async function derive(password: string, salt: Buffer, logN: number, r: number, p: number, len: number): Promise<Buffer> {
  if (running >= MAX_PARALLEL) {
    if (queue.length >= MAX_QUEUE) throw new AppError('rate-limited', { retryAfterSec: 5 });
    await new Promise<void>((go) => queue.push(go)); // la place nous est transmise directement
  } else running++;
  try {
    const N = 2 ** logN;
    return await new Promise<Buffer>((ok, fail) =>
      scrypt(password.normalize('NFKC'), salt, len, { N, r, p, maxmem: 256 * N * r }, (err, key) => (err ? fail(err) : ok(key))),
    );
  } finally {
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

/** Empreinte autonome : `scrypt$logN$r$p$sel$clé`, sel et clé en base64url. */
export async function hashPassword(password: string, logN: number): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, logN, R, P, KEY_LEN);
  return ['scrypt', logN, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, logN, r, p, salt, key] = stored.split('$');
  if (algo !== 'scrypt' || !logN || !r || !p || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await derive(password, Buffer.from(salt, 'base64url'), Number(logN), Number(r), Number(p), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Vrai si l'empreinte date de paramètres plus faibles que ceux d'aujourd'hui. */
export const needsRehash = (stored: string, logN: number): boolean =>
  !stored.startsWith(`scrypt$${logN}$${R}$${P}$`);

/** Empreinte de comparaison pour les comptes inconnus : la réponse prend le même temps. */
const decoys = new Map<number, Promise<string>>();
export function decoyHash(logN: number): Promise<string> {
  let h = decoys.get(logN);
  if (!h) decoys.set(logN, (h = hashPassword(randomBytes(16).toString('hex'), logN)));
  return h;
}

/** Racines trop courantes, comparées sans casse ni chiffres ou symboles autour. */
const COMMON = [
  'password', 'passw0rd', 'motdepasse', 'azerty', 'azertyuiop', 'qwerty', 'qwertyuiop', 'qwertz', 'letmein', 'iloveyou', 'jetaime',
  'bonjour', 'welcome', 'bienvenue', 'football', 'baseball', 'superman', 'batman', 'dragon', 'monkey', 'princess', 'princesse', 'soleil',
  'sunshine', 'doudou', 'loulou', 'chouchou', 'marseille', 'administrator', 'administrateur', 'admin', 'anglemort', 'angle-mort', 'trustno',
];

/** Refuse les mots de passe trop courts, trop courants, répétitifs ou tirés du compte. */
export function isWeakPassword(password: string, account: { email: string; name: string }): boolean {
  if ([...password].length < LIMITS.passwordMin || password.length > PASSWORD_MAX) return true;
  const p = password.toLowerCase();
  if (new Set(p).size < 5) return true;
  if (isSequence(p)) return true;
  const core = p.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  if (COMMON.includes(core) || COMMON.some((c) => core === c + c)) return true;
  const email = account.email.toLowerCase();
  const bare = p.replace(/[\d\W_]+$/, '');
  return [email, email.split('@')[0] ?? '', account.name.toLowerCase()].some((s) => s.length >= 4 && (p === s || bare === s));
}

/** 1234567890, abcdefghij, 9876543210 : chaque caractère suit le précédent. */
function isSequence(s: string): boolean {
  const steps = [...s].slice(1).map((c, i) => c.charCodeAt(0) - s.charCodeAt(i));
  const ups = steps.filter((d) => d === 1 || d === -9).length;
  const downs = steps.filter((d) => d === -1 || d === 9).length;
  return Math.max(ups, downs) >= steps.length - 1;
}
