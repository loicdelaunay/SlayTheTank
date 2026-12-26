import type { Socket } from 'node:net';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { LogController, type FastifyError, type FastifyInstance } from 'fastify';
import pkg from '../package.json' with { type: 'json' };
import { Accounts } from './auth/accounts.ts';
import { Sessions } from './auth/sessions.ts';
import { Background } from './background.ts';
import type { Config } from './config.ts';
import type { Db } from './db/db.ts';
import { migrate } from './db/migrations.ts';
import { AppError, safeError } from './errors.ts';
import type { GameEngine } from './game/engine.ts';
import { Rooms } from './game/rooms.ts';
import { GameStore } from './game/store.ts';
import { Limiter } from './http/limits.ts';
import { compileTrust, ipKey, withoutBase } from './http/network.ts';
import { COOKIE, registerRoutes } from './http/routes.ts';
import { guardApi, registerSecurity } from './http/security.ts';
import { registerWeb } from './http/static.ts';
import { createMailer, type Mailer } from './mail/mailer.ts';
import type { ApiError } from './protocol.ts';
import { Gateway } from './ws.ts';

const PURGE_EVERY_MS = 3_600_000;
/** À l'arrêt, temps laissé aux requêtes en cours. */
const HTTP_GRACE_MS = 2_000;
/** À l'arrêt, un SMTP muet ne doit pas retenir le processus. */
const MAIL_GRACE_MS = 3_000;

export interface AppDeps {
  cfg: Config;
  db: Db;
  engine: GameEngine;
  /** Remplacés dans les tests. */
  mailer?: Mailer;
  logStream?: { write(line: string): void };
}

export interface App {
  http: FastifyInstance;
  accounts: Accounts;
  rooms: Rooms;
  background: Background;
  /** Écoute et renvoie le port. */
  listen(): Promise<number>;
  /** Arrêt propre : parties enregistrées, connexions fermées. La base reste ouverte (elle est à l'appelant). */
  close(): Promise<void>;
}

export async function buildApp({ cfg, db, engine, mailer: customMailer, logStream }: AppDeps): Promise<App> {
  const trusted = compileTrust(cfg.trustedProxies);
  const http = Fastify({
    logger: {
      level: cfg.logLevel,
      base: null,
      ...(logStream ? { stream: logStream } : {}),
    },
    // Le journal d'accès par défaut écrit l'IP et l'adresse complète (jetons compris) : on tient le nôtre.
    logController: new LogController({ disableRequestLogging: true }),
    trustProxy: cfg.trustedProxies.length ? trusted : false,
    bodyLimit: 16 * 1024,
    requestTimeout: 30_000,
    rewriteUrl: (req) => withoutBase(req.url ?? '/', cfg.basePath),
  });
  const log = http.log;

  const applied = await migrate(db);
  if (applied.length) log.info({ migrations: applied }, 'migrations appliquées');

  const background = new Background(log);
  const mailer = customMailer ?? createMailer(cfg, log, background);
  const limiter = new Limiter(cfg.rateScale);
  const sessions = new Sessions(db, cfg.sessionTtlMs);
  const store = new GameStore(db);
  const rooms = new Rooms({ cfg, engine, store, log });
  const gateway = new Gateway({
    cfg, rooms, limiter, log, trusted,
    sessionOf: (req) => sessions.resolve(http.parseCookie(req.headers.cookie ?? '')[COOKIE]),
  });
  const accounts = new Accounts({
    cfg, db, sessions, store, rooms, mailer, limiter, background,
    dropSockets: (userId, which) => gateway.drop(userId, which),
  });

  http.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    const known = err instanceof AppError ? err : fromHttpError(err);
    if (known.status >= 500) log.error({ err: safeError(err), route: `${req.method} ${req.routeOptions.url ?? '-'}` }, 'requête en échec');
    reply.header('cache-control', 'no-store');
    if (known.retryAfterSec !== undefined) reply.header('retry-after', known.retryAfterSec);
    return reply.code(known.status).send({ error: known.code } satisfies ApiError);
  });
  http.addHook('onResponse', async (req, reply) => {
    log.debug({ route: `${req.method} ${req.routeOptions.url ?? '-'}`, status: reply.statusCode, ms: Math.round(reply.elapsedTime) }, 'requête');
  });

  await http.register(cookie);
  registerSecurity(http, cfg);
  await http.register(
    async (api) => {
      guardApi(api, cfg);
      await api.register(rateLimit, { global: true, max: 300 * cfg.rateScale, timeWindow: '1 minute', cache: 20_000, keyGenerator: (req) => ipKey(req.ip) });
      registerRoutes(api, { cfg, db, accounts, sessions, rooms, store, version: pkg.version, online: () => gateway.online });
    },
    { prefix: '/api' },
  );
  await registerWeb(http, cfg);

  const restored = await rooms.restore();
  if (restored) log.info({ lobbies: restored }, 'salons repris');
  gateway.listen(http.server);
  // Toutes les connexions, même muettes, à moitié reçues ou refusées en WebSocket : à l'arrêt, aucune ne doit nous retenir.
  const sockets = new Set<Socket>();
  http.server.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });

  const purge = async (): Promise<void> => {
    limiter.sweep();
    const removed = await accounts.purge();
    if (removed.sessions || removed.accounts) log.info(removed, 'purge');
  };
  background.run('purge', purge);
  const purgeTimer = setInterval(() => background.run('purge', purge), PURGE_EVERY_MS).unref();

  return {
    http, accounts, rooms, background,
    async listen() {
      await http.listen({ host: cfg.host, port: cfg.port });
      const address = http.server.address();
      return typeof address === 'object' && address ? address.port : cfg.port;
    },
    async close() {
      clearInterval(purgeTimer);
      await gateway.close();
      await rooms.flush(); // les parties d'abord : rien de ce qui suit ne doit pouvoir en priver les joueurs
      const cut = setTimeout(() => sockets.forEach((s) => s.destroy()), HTTP_GRACE_MS);
      await http.close().finally(() => clearTimeout(cut));
      const lost = await rooms.flush(); // ce qu'ont changé les dernières requêtes
      if (lost) log.error({ lobbies: lost }, 'salons non enregistrés à l’arrêt');
      mailer.close();
      await Promise.race([background.idle(), new Promise((ok) => setTimeout(ok, MAIL_GRACE_MS).unref())]);
    },
  };
}

/** Erreurs de Fastify et de ses greffons (corps illisible, trop gros, débit dépassé) ; le reste est une panne. */
function fromHttpError(err: FastifyError): AppError {
  const status = typeof err.statusCode === 'number' ? err.statusCode : 500;
  if (status === 429) return new AppError('rate-limited');
  if (status === 404) return new AppError('not-found');
  if (status >= 400 && status < 500) return new AppError('bad-request', { status });
  return new AppError('server-error');
}
