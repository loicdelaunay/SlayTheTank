import { randomBytes } from 'node:crypto';
import type { Background } from '../background.ts';
import type { Config } from '../config.ts';
import { uniqueViolation, type Db } from '../db/db.ts';
import { AppError } from '../errors.ts';
import type { Rooms } from '../game/rooms.ts';
import { ERASED_NAME, type GameStore } from '../game/store.ts';
import type { Limiter } from '../http/limits.ts';
import { networkKey } from '../http/network.ts';
import type { Mailer } from '../mail/mailer.ts';
import type { Lang, Me } from '../protocol.ts';
import { cleanName, nameKey } from './names.ts';
import { decoyHash, hashPassword, isWeakPassword, needsRehash, verifyPassword } from './password.ts';
import { hashToken, newToken, TOKEN_SHAPE, type Session, type Sessions, type User } from './sessions.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const RULES = {
  loginPair: { max: 8, windowMs: 15 * MINUTE }, // par adresse et par IP
  loginFailures: { max: 60, windowMs: HOUR }, // échecs par adresse, toutes IP confondues : au-delà, régime serré
  loginTight: { max: 5, windowMs: HOUR }, // en régime serré, par adresse et par réseau
  password: { max: 10, windowMs: 15 * MINUTE }, // mot de passe redemandé une fois connecté
  mailMinute: { max: 1, windowMs: MINUTE },
  mailHour: { max: 5, windowMs: HOUR },
  rename: { max: 10, windowMs: 24 * HOUR },
};

export interface AccountDeps {
  cfg: Config;
  db: Db;
  sessions: Sessions;
  store: GameStore;
  rooms: Rooms;
  mailer: Mailer;
  limiter: Limiter;
  background: Background;
  /** Ferme les WebSocket d'un compte dont la session vient de tomber. */
  dropSockets: (userId: string, which?: (sessionHash: string) => boolean) => void;
}

export const normalizeEmail = (email: string): string => email.trim().normalize('NFC').toLowerCase();

/** Inscription, connexion, jetons par e-mail, profil, export et suppression. */
export class Accounts {
  readonly #d: AccountDeps;
  constructor(deps: AccountDeps) {
    this.#d = deps;
  }

  async me(user: User): Promise<Me> {
    return {
      id: user.id,
      email: user.email,
      // Un serveur sans e-mails ne peut rien confirmer : il ne le réclame pas.
      emailVerified: !!user.email_verified_at || this.#mute,
      name: user.name,
      lang: user.lang,
      ...(await this.#d.store.progress(user.id)),
      lobby: this.#d.rooms.codeOf(user.id),
    };
  }

  // ─── Inscription et connexion ───────────────────────────────────────────────────────────────────
  async register(o: { email: string; password: string; name: string; lang: Lang }): Promise<{ user: User; token: string }> {
    const { db, cfg } = this.#d;
    const email = normalizeEmail(o.email);
    const name = cleanName(o.name);
    if (!name) throw new AppError('bad-name');
    if (isWeakPassword(o.password, { email, name })) throw new AppError('weak-password');
    const hash = await hashPassword(o.password, cfg.scryptLogN);
    let user: User | undefined;
    try {
      [user] = await db.query<User>(
        `INSERT INTO users (id, email, name, name_key, password_hash, lang, terms_accepted_at) VALUES ($1, $2, $3, $4, $5, $6, now())
         RETURNING id, email, email_verified_at, name, lang, password_hash, created_at`,
        [randomBytes(10).toString('hex'), email, name, nameKey(name), hash, o.lang],
      );
    } catch (err) {
      throw conflict(err);
    }
    if (!user) throw new Error('compte non créé');
    await this.#sendVerification(user);
    return { user, token: await this.#d.sessions.create(user.id) };
  }

  async login(o: { email: string; password: string; ip: string }): Promise<{ user: User; token: string }> {
    const { db, cfg, limiter } = this.#d;
    const email = normalizeEmail(o.email);
    const [failures, pair, tight] = [`login:${email}`, `login:${email}|${o.ip}`, `login:${email}|${networkKey(o.ip)}/net`];
    // Compté avant la vérification : des essais lancés en parallèle ne contournent pas la limite.
    limiter.hit(pair, RULES.loginPair);
    // Attaque menée depuis beaucoup d'IP : chaque réseau n'a plus que quelques essais, mais personne n'est refusé à cause des
    // autres. Bloquer l'adresse elle-même permettrait à n'importe qui d'empêcher un joueur de se connecter.
    if (limiter.reached(failures, RULES.loginFailures)) limiter.hit(tight, RULES.loginTight);
    const [user] = await db.query<User>(
      'SELECT id, email, email_verified_at, name, lang, password_hash, created_at FROM users WHERE email = $1', [email],
    );
    // Compte inconnu : même calcul, même durée, même réponse.
    const ok = await verifyPassword(o.password, user?.password_hash ?? (await decoyHash(cfg.scryptLogN)));
    if (!user || !ok) {
      limiter.allow(failures, RULES.loginFailures);
      throw new AppError('bad-credentials');
    }
    limiter.clear(pair);
    limiter.clear(tight);
    if (needsRehash(user.password_hash, cfg.scryptLogN)) {
      await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [user.id, await hashPassword(o.password, cfg.scryptLogN)]);
    }
    return { user, token: await this.#d.sessions.create(user.id) };
  }

  async logout(s: Session): Promise<void> {
    await this.#d.sessions.revoke(s.tokenHash);
    this.#d.dropSockets(s.user.id, (hash) => hash === s.tokenHash);
  }

  // ─── Jetons par e-mail ──────────────────────────────────────────────────────────────────────────
  /**
   * Confirme l'adresse. Le lien ne suffit pas, il faut aussi être connecté au compte : sinon, qui s'inscrit avec l'adresse d'un
   * autre n'aurait qu'à attendre son clic pour garder, avec son propre mot de passe, un compte confirmé à ce nom.
   */
  async verify(token: string, signedIn: User | null): Promise<User> {
    const { db } = this.#d;
    const [row] = await db.query<{ user_id: string }>(
      `SELECT user_id FROM email_tokens WHERE token_hash = $1 AND kind = 'verify' AND expires_at > $2`, [hashToken(token), new Date()],
    );
    if (!row) {
      if (signedIn?.email_verified_at) return signedIn; // lien ouvert deux fois : pour lui, ce n'est pas une erreur
      throw new AppError('bad-token');
    }
    if (row.user_id !== signedIn?.id) throw new AppError('unauthorized'); // le jeton reste valable pour après la connexion
    await db.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [signedIn.id]);
    await db.query(`DELETE FROM email_tokens WHERE user_id = $1 AND kind = 'verify'`, [signedIn.id]);
    return this.#user(signedIn.id);
  }

  async resend(user: User): Promise<void> {
    if (user.email_verified_at) return;
    this.#d.limiter.hit(`resend:m:${user.id}`, RULES.mailMinute);
    this.#d.limiter.hit(`resend:h:${user.id}`, RULES.mailHour);
    await this.#sendVerification(user);
  }

  /** Toujours muet : ni le résultat ni la durée ne disent si l'adresse a un compte. */
  forgot(rawEmail: string): void {
    if (this.#mute) throw new AppError('no-mail');
    const email = normalizeEmail(rawEmail);
    this.#d.background.run('forgot', async () => {
      const { limiter, db, cfg, mailer } = this.#d;
      if (!limiter.allow(`forgot:m:${email}`, RULES.mailMinute) || !limiter.allow(`forgot:h:${email}`, RULES.mailHour)) return;
      const [user] = await db.query<{ id: string; lang: Lang; email: string }>('SELECT id, lang, email FROM users WHERE email = $1', [email]);
      if (!user) return;
      const token = await this.#issue(user.id, 'reset', cfg.resetTokenTtlMs);
      mailer.send(user.email, user.lang, { kind: 'reset', link: this.#link('reset', token) });
    });
  }

  async reset(token: string, password: string): Promise<{ user: User; token: string }> {
    const { db, cfg, sessions, mailer } = this.#d;
    if (!TOKEN_SHAPE.test(token)) throw new AppError('bad-token');
    // Le jeton n'est consommé qu'avec un mot de passe acceptable : un refus n'oblige pas à tout refaire.
    const [owner] = await db.query<{ email: string; name: string }>(
      `SELECT u.email, u.name FROM email_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = $1 AND t.kind = 'reset' AND t.expires_at > $2`,
      [hashToken(token), new Date()],
    );
    if (!owner) throw new AppError('bad-token');
    if (isWeakPassword(password, owner)) throw new AppError('weak-password');
    const hash = await hashPassword(password, cfg.scryptLogN);
    // Usage unique : la suppression et la lecture sont une seule instruction.
    const [used] = await db.query<{ user_id: string }>(
      `DELETE FROM email_tokens WHERE token_hash = $1 AND kind = 'reset' AND expires_at > $2 RETURNING user_id`, [hashToken(token), new Date()],
    );
    if (!used) throw new AppError('bad-token');
    const userId = used.user_id;
    // Recevoir ce message prouve aussi que l'adresse est la bonne.
    await db.query('UPDATE users SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [userId, hash]);
    await db.query('DELETE FROM email_tokens WHERE user_id = $1', [userId]);
    await sessions.revokeAll(userId);
    this.#d.dropSockets(userId);
    const user = await this.#user(userId);
    mailer.send(user.email, user.lang, { kind: 'password-changed' });
    return { user, token: await sessions.create(userId) };
  }

  // ─── Profil ─────────────────────────────────────────────────────────────────────────────────────
  async update(s: Session, o: { name?: string; lang?: Lang; password?: { current: string; next: string } }): Promise<User> {
    const { db, cfg, sessions, mailer, rooms, limiter } = this.#d;
    const { user } = s;
    // Tout est vérifié avant la première écriture : une requête refusée ne change rien.
    const name = o.name === undefined ? undefined : cleanName(o.name);
    if (name === null) throw new AppError('bad-name');
    let hash: string | undefined;
    if (o.password) {
      await this.#checkPassword(user, o.password.current);
      if (isWeakPassword(o.password.next, { email: user.email, name: name ?? user.name })) throw new AppError('weak-password');
      hash = await hashPassword(o.password.next, cfg.scryptLogN);
    }
    const renamed = name !== undefined && name !== user.name;
    if (renamed) limiter.hit(`rename:${user.id}`, RULES.rename);
    try {
      await db.tx(async (q) => {
        await q.query(
          `UPDATE users SET name = COALESCE($2, name), name_key = COALESCE($3, name_key), lang = COALESCE($4, lang), password_hash = COALESCE($5, password_hash) WHERE id = $1`,
          [user.id, name ?? null, name ? nameKey(name) : null, o.lang ?? null, hash ?? null],
        );
        // Un lien « mot de passe oublié » encore en attente annulerait ce choix.
        if (hash) await q.query(`DELETE FROM email_tokens WHERE user_id = $1 AND kind = 'reset'`, [user.id]);
      });
    } catch (err) {
      throw conflict(err);
    }
    if (hash) {
      await sessions.revokeAll(user.id, s.tokenHash);
      this.#d.dropSockets(user.id, (h) => h !== s.tokenHash);
      mailer.send(user.email, o.lang ?? user.lang, { kind: 'password-changed' });
    }
    if (renamed) await rooms.rename(user.id, name);
    return this.#user(user.id);
  }

  /** Toutes les données du compte (droit d'accès et de portabilité). */
  async export(user: User): Promise<Record<string, unknown>> {
    const { db, store, rooms } = this.#d;
    const [account] = await db.query<{ terms_accepted_at: Date }>('SELECT terms_accepted_at FROM users WHERE id = $1', [user.id]);
    const sessions = await db.query('SELECT created_at, last_used_at, expires_at FROM sessions WHERE user_id = $1 ORDER BY created_at', [user.id]);
    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id, email: user.email, emailVerifiedAt: user.email_verified_at, name: user.name, lang: user.lang, createdAt: user.created_at,
        termsAcceptedAt: account?.terms_accepted_at ?? null,
      },
      sessions: sessions.map((r) => ({ createdAt: r.created_at, lastUsedAt: r.last_used_at, expiresAt: r.expires_at })),
      ...(await store.progress(user.id)),
      collection: await store.collection(user.id),
      history: (await store.results(user.id, null, 100_000)).map(({ run, ...gains }) => ({ ...run, ...gains })),
      currentLobby: rooms.codeOf(user.id),
    };
  }

  async remove(user: User, password: string): Promise<void> {
    await this.#checkPassword(user, password);
    await this.#d.rooms.removeUser(user.id);
    await this.#d.db.tx(async (q) => {
      // Les parties jouées ensemble restent dans l'historique des autres, sans le pseudo ni l'id.
      await q.query(
        `UPDATE run_history SET players = (
           SELECT jsonb_agg(CASE WHEN p.v ->> 'id' = $1 THEN jsonb_build_object('name', $2::text, 'tank', p.v ->> 'tank') ELSE p.v END ORDER BY p.n)
             FROM jsonb_array_elements(players) WITH ORDINALITY AS p (v, n))
         WHERE players @> jsonb_build_array(jsonb_build_object('id', $1::text))`,
        [user.id, ERASED_NAME],
      );
      await q.query('DELETE FROM users WHERE id = $1', [user.id]);
    });
    this.#d.dropSockets(user.id);
  }

  /** Sessions et jetons périmés, comptes jamais confirmés. */
  async purge(now = Date.now()): Promise<{ sessions: number; accounts: number }> {
    const { db, cfg, rooms } = this.#d;
    await db.query('DELETE FROM email_tokens WHERE expires_at <= $1', [new Date(now)]);
    const sessions = await db.query('DELETE FROM sessions WHERE expires_at <= $1 RETURNING 1 AS x', [new Date(now)]);
    if (!cfg.requireVerifiedEmail) return { sessions: sessions.length, accounts: 0 };
    const stale = await db.query<{ id: string }>(
      'DELETE FROM users WHERE email_verified_at IS NULL AND created_at <= $1 RETURNING id', [new Date(now - cfg.unverifiedTtlMs)],
    );
    for (const { id } of stale) {
      await rooms.removeUser(id);
      this.#d.dropSockets(id);
    }
    return { sessions: sessions.length, accounts: stale.length };
  }

  /** Serveur ouvert sans SMTP. En développement, les e-mails s'écrivent dans le journal. */
  get #mute(): boolean { const { cfg } = this.#d; return cfg.production && !cfg.smtp && !cfg.requireVerifiedEmail; }

  // ─── Rouages ────────────────────────────────────────────────────────────────────────────────────
  async #user(id: string): Promise<User> {
    const [user] = await this.#d.db.query<User>(
      'SELECT id, email, email_verified_at, name, lang, password_hash, created_at FROM users WHERE id = $1', [id],
    );
    if (!user) throw new AppError('unauthorized');
    return user;
  }

  async #checkPassword(user: User, password: string): Promise<void> {
    const key = `password:${user.id}`;
    this.#d.limiter.hit(key, RULES.password);
    if (!(await verifyPassword(password, user.password_hash))) throw new AppError('bad-credentials');
    this.#d.limiter.clear(key);
  }

  async #sendVerification(user: Pick<User, 'id' | 'email' | 'lang'>): Promise<void> {
    const token = await this.#issue(user.id, 'verify', this.#d.cfg.verifyTokenTtlMs);
    this.#d.mailer.send(user.email, user.lang, { kind: 'verify', link: this.#link('verify', token) });
  }

  /** Le jeton est dans le fragment : le navigateur ne l'envoie ni au serveur, ni au proxy, ni dans l'en-tête Referer. */
  #link(page: 'verify' | 'reset', token: string): string {
    return `${this.#d.cfg.publicUrl}/${page}#token=${token}`;
  }

  async #issue(userId: string, kind: 'verify' | 'reset', ttlMs: number): Promise<string> {
    const token = newToken();
    await this.#d.db.query('INSERT INTO email_tokens (token_hash, user_id, kind, expires_at) VALUES ($1, $2, $3, $4)', [
      hashToken(token), userId, kind, new Date(Date.now() + ttlMs),
    ]);
    return token;
  }
}

function conflict(err: unknown): unknown {
  const constraint = uniqueViolation(err);
  if (constraint === 'users_email_unique') return new AppError('email-taken');
  if (constraint === 'users_name_unique') return new AppError('name-taken');
  return err;
}
