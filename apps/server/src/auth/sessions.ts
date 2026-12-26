import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db/db.ts';
import type { Lang } from '../protocol.ts';

export interface User {
  id: string;
  email: string;
  email_verified_at: Date | null;
  name: string;
  lang: Lang;
  password_hash: string;
  created_at: Date;
}
export interface Session {
  user: User;
  tokenHash: string;
  /** Vrai si l'expiration vient d'être repoussée : le cookie doit être renvoyé. */
  renewed: boolean;
}

/** Jeton aléatoire de 256 bits ; seule son empreinte va en base. */
export const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

const RENEW_AFTER_MS = 3_600_000;
const MAX_PER_USER = 20;

export class Sessions {
  readonly #db: Db;
  readonly #ttlMs: number;
  constructor(db: Db, ttlMs: number) {
    this.#db = db;
    this.#ttlMs = ttlMs;
  }

  async create(userId: string): Promise<string> {
    const token = newToken();
    await this.#db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [
      hashToken(token), userId, new Date(Date.now() + this.#ttlMs),
    ]);
    await this.#db.query(
      `DELETE FROM sessions WHERE token_hash IN (
         SELECT token_hash FROM sessions WHERE user_id = $1 ORDER BY last_used_at DESC, created_at DESC OFFSET ${MAX_PER_USER})`,
      [userId],
    );
    return token;
  }

  async resolve(token: string | undefined): Promise<Session | null> {
    if (!token || !TOKEN_SHAPE.test(token)) return null;
    const tokenHash = hashToken(token);
    const [row] = await this.#db.query<User & { last_used_at: Date }>(
      `SELECT u.id, u.email, u.email_verified_at, u.name, u.lang, u.password_hash, u.created_at, s.last_used_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [tokenHash, new Date()],
    );
    if (!row) return null;
    const { last_used_at, ...user } = row;
    // Expiration glissante, écrite au plus une fois par heure.
    const renewed = Date.now() - last_used_at.getTime() > Math.min(RENEW_AFTER_MS, this.#ttlMs / 4);
    if (renewed) {
      await this.#db.query('UPDATE sessions SET last_used_at = $2, expires_at = $3 WHERE token_hash = $1', [
        tokenHash, new Date(), new Date(Date.now() + this.#ttlMs),
      ]);
    }
    return { user, tokenHash, renewed };
  }

  async revoke(tokenHash: string): Promise<void> {
    await this.#db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }

  /** Ferme toutes les sessions d'un compte, sauf éventuellement celle qui demande. */
  async revokeAll(userId: string, exceptHash = ''): Promise<void> {
    await this.#db.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, exceptHash]);
  }
}
