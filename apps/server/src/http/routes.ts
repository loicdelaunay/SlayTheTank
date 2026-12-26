import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Accounts } from '../auth/accounts.ts';
import type { Session, Sessions, User } from '../auth/sessions.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db/db.ts';
import { AppError } from '../errors.ts';
import * as shape from '../game/messages.ts';
import type { Rooms } from '../game/rooms.ts';
import type { GameStore } from '../game/store.ts';
import { PASSWORD_MAX } from '../auth/password.ts';
import { ipKey } from './network.ts';

export const COOKIE = 'am_session';
export const HISTORY_PAGE = 20;

const lang = z.enum(['fr', 'en']);
const email = z.string().trim().max(254).pipe(z.email());
/** La longueur minimale relève de `weak-password` ; ici on borne seulement le travail du serveur. */
const password = z.string().max(PASSWORD_MAX * 4);
const token = z.string().max(200);

const bodies = {
  register: z.object({ email, password, name: z.string().max(200), lang, acceptTerms: z.literal(true) }),
  login: z.object({ email: z.string().max(254), password }),
  token: z.object({ token }),
  forgot: z.object({ email }),
  reset: z.object({ token, password }),
  patch: z.object({ name: z.string().max(200).optional(), lang: lang.optional(), password: z.object({ current: password, next: password }).optional() }),
  remove: z.object({ password }),
  create: z.object({ visibility: shape.visibility, difficulty: shape.difficulty, maxPlayers: shape.maxPlayers, tank: shape.tank }),
  join: z.object({ tank: shape.tank.optional() }).nullish(),
};
const historyQuery = z.object({ before: z.string().regex(/^\d{1,18}$/).optional() });

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new AppError('bad-request');
  return r.data;
}

export interface RouteDeps {
  cfg: Config;
  db: Db;
  accounts: Accounts;
  sessions: Sessions;
  rooms: Rooms;
  store: GameStore;
  version: string;
}

/** Routes /api. Les limites par compte et par adresse sont dans `Accounts` ; ici, celles par IP. */
export function registerRoutes(api: FastifyInstance, d: RouteDeps): void {
  const { cfg, accounts, rooms, store } = d;
  const perIp = (max: number, timeWindow: string) => ({ config: { rateLimit: { max: max * cfg.rateScale, timeWindow } } });

  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax', secure: cfg.cookieSecure } as const;
  const setCookie = (reply: FastifyReply, value: string): void => {
    reply.setCookie(COOKIE, value, { ...cookieOptions, maxAge: Math.floor(cfg.sessionTtlMs / 1000) });
  };
  const session = async (req: FastifyRequest, reply: FastifyReply): Promise<Session | null> => {
    const value = req.cookies[COOKIE];
    const s = await d.sessions.resolve(value);
    if (s?.renewed && value) setCookie(reply, value);
    return s;
  };
  const signedIn = async (req: FastifyRequest, reply: FastifyReply): Promise<Session> => {
    const s = await session(req, reply);
    if (!s) throw new AppError('unauthorized');
    return s;
  };
  const player = async (req: FastifyRequest, reply: FastifyReply): Promise<User> => {
    const { user } = await signedIn(req, reply);
    if (cfg.requireVerifiedEmail && !user.email_verified_at) throw new AppError('email-unverified');
    return user;
  };
  /** Ouvre une session ; celle que le navigateur portait déjà est fermée. */
  const enter = async (req: FastifyRequest, reply: FastifyReply, o: { user: User; token: string }) => {
    const previous = await d.sessions.resolve(req.cookies[COOKIE]);
    if (previous) await accounts.logout(previous);
    setCookie(reply, o.token);
    return { me: await accounts.me(o.user) };
  };

  // ─── Comptes ────────────────────────────────────────────────────────────────────────────────────
  api.post('/auth/register', perIp(10, '1 hour'), async (req, reply) => enter(req, reply, await accounts.register(read(bodies.register, req.body))));

  api.post('/auth/login', perIp(40, '15 minutes'), async (req, reply) =>
    enter(req, reply, await accounts.login({ ...read(bodies.login, req.body), ip: ipKey(req.ip) })));

  api.post('/auth/logout', async (req, reply) => {
    const s = await session(req, reply);
    if (s) await accounts.logout(s);
    reply.clearCookie(COOKIE, cookieOptions);
    return { ok: true };
  });

  api.post('/auth/verify', perIp(40, '15 minutes'), async (req, reply) => {
    const { token } = read(bodies.token, req.body);
    const current = await session(req, reply);
    let user: User;
    try {
      user = await accounts.verify(token);
    } catch (err) {
      // Lien ouvert deux fois : le compte est déjà confirmé, ce n'est pas une erreur pour lui.
      if (err instanceof AppError && err.code === 'bad-token' && current?.user.email_verified_at) return { me: await accounts.me(current.user) };
      throw err;
    }
    if (current?.user.id === user.id) return { me: await accounts.me(user) };
    return enter(req, reply, { user, token: await d.sessions.create(user.id) });
  });

  api.post('/auth/resend', perIp(20, '1 hour'), async (req, reply) => {
    await accounts.resend((await signedIn(req, reply)).user);
    return { ok: true };
  });

  api.post('/auth/forgot', perIp(20, '1 hour'), async (req) => {
    accounts.forgot(read(bodies.forgot, req.body).email);
    return { ok: true };
  });

  api.post('/auth/reset', perIp(20, '1 hour'), async (req, reply) => {
    const o = read(bodies.reset, req.body);
    return enter(req, reply, await accounts.reset(o.token, o.password));
  });

  // ─── Profil ─────────────────────────────────────────────────────────────────────────────────────
  api.get('/me', async (req, reply) => {
    const s = await session(req, reply);
    return { me: s && (await accounts.me(s.user)) };
  });

  api.patch('/me', perIp(60, '15 minutes'), async (req, reply) => {
    const s = await signedIn(req, reply);
    return { me: await accounts.me(await accounts.update(s, read(bodies.patch, req.body))) };
  });

  api.get('/me/export', perIp(20, '1 hour'), async (req, reply) => {
    const { user } = await signedIn(req, reply);
    reply.header('content-disposition', 'attachment; filename="angle-mort-export.json"');
    return accounts.export(user);
  });

  api.delete('/me', perIp(20, '1 hour'), async (req, reply) => {
    const { user } = await signedIn(req, reply);
    await accounts.remove(user, read(bodies.remove, req.body).password);
    reply.clearCookie(COOKIE, cookieOptions);
    return { ok: true };
  });

  api.get('/me/history', async (req, reply) => {
    const { user } = await signedIn(req, reply);
    return { runs: await store.history(user.id, read(historyQuery, req.query).before ?? null, HISTORY_PAGE) };
  });

  api.get('/me/collection', async (req, reply) => store.collection((await signedIn(req, reply)).user.id));

  // ─── Salons ─────────────────────────────────────────────────────────────────────────────────────
  api.get('/lobbies', async (req, reply) => {
    await signedIn(req, reply);
    return { lobbies: rooms.listPublic() };
  });

  api.post('/lobbies', perIp(120, '15 minutes'), async (req, reply) => {
    const user = await player(req, reply);
    return { code: await rooms.create(user, read(bodies.create, req.body)) };
  });

  // Appelée aussi à chaque rechargement de page. Assez basse pour rendre vaine la recherche de codes privés au hasard.
  api.post<{ Params: { code: string } }>('/lobbies/:code/join', perIp(120, '15 minutes'), async (req, reply) => {
    const user = await player(req, reply);
    const code = shape.lobbyCode.safeParse(req.params.code);
    if (!code.success) throw new AppError('not-found');
    return { code: await rooms.join(user, code.data, read(bodies.join, req.body)?.tank) };
  });

  api.get('/health', { config: { rateLimit: false } }, async (_req, reply) => {
    try {
      await withTimeout(d.db.query('SELECT 1'), 3_000);
      return { ok: true, version: d.version };
    } catch {
      reply.code(503);
      return { ok: false, version: d.version };
    }
  });
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error('délai dépassé')), ms)));
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}
