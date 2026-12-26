import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { LIMITS } from './protocol.ts';

/** Variable booléenne : true/false, 1/0, yes/no, on/off. Vide = absente. */
const bool = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => ['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'].includes(v), 'attendu : true ou false')
  .transform((v) => ['true', '1', 'yes', 'on'].includes(v));

const int = (min: number, max: number) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, 'nombre entier attendu')
    .transform(Number)
    .refine((n) => n >= min && n <= max, `attendu entre ${min} et ${max}`);

const origin = z
  .string()
  .trim()
  .refine((v) => /^https?:\/\/[^/\s]+\/?$/.test(v) && URL.canParse(v), 'adresse http(s) sans chemin attendue')
  .transform((v) => new URL(v).origin);

/** Adresse du jeu, avec son dossier s'il partage un site : https://exemple.fr/jeu. Sans barre finale. */
const publicAddress = z
  .string()
  .trim()
  .refine((v) => /^https?:\/\/[^/\s?#]+(\/[\w.~-]+)*\/?$/.test(v) && URL.canParse(v), 'adresse http(s) attendue, comme https://exemple.fr ou https://exemple.fr/jeu')
  .transform((v) => { const u = new URL(v); return u.origin + u.pathname.replace(/\/$/, ''); });

const envSchema = z.object({
  NODE_ENV: z.enum(['production', 'development', 'test']).default('development'),
  HOST: z.string().trim().default('0.0.0.0'),
  PORT: int(0, 65535).default(3000),
  PUBLIC_URL: publicAddress.optional(),
  ALLOWED_ORIGINS: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean))
    .pipe(z.array(origin))
    .default([]),
  TRUST_PROXY: z.string().trim().default('false'),
  WEB_DIST: z.string().trim().optional(),
  DATABASE_URL: z
    .string()
    .trim()
    .regex(/^postgres(ql)?:\/\//, 'attendu : postgres://...')
    .optional(),
  DATABASE_POOL: int(1, 100).default(10),
  PGLITE_DIR: z.string().trim().default('.data/pglite'),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: int(1, 65535).default(587),
  SMTP_SECURE: bool.optional(),
  SMTP_REQUIRE_TLS: bool.optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().trim().optional(),
  REQUIRE_EMAIL_VERIFICATION: bool.optional(),
  SESSION_TTL_DAYS: int(1, 365).default(30),
  UNVERIFIED_TTL_DAYS: int(1, 365).default(7),
  AWAY_VOTE_AFTER_MS: int(0, 86_400_000).default(LIMITS.awayVoteAfterMs),
  WAITING_TTL_MINUTES: int(1, 1440).default(30),
  PLAYING_TTL_DAYS: int(1, 365).default(7),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  requireTls: boolean;
  user?: string;
  pass?: string;
}

export interface Config {
  production: boolean;
  host: string;
  port: number;
  /** Adresse complète du jeu, sans barre finale. */
  publicUrl: string;
  /** Dossier du site où le jeu est servi : '' ou '/jeu'. */
  basePath: string;
  /** Origines acceptées par le WebSocket et les requêtes qui modifient. */
  origins: string[];
  /** Accepte aussi toute origine localhost (développement). */
  allowLocalOrigins: boolean;
  /** IP et CIDR des proxys de confiance ; vide = aucun. */
  trustedProxies: string[];
  webDist: string | null;
  database: { kind: 'postgres'; url: string; pool: number } | { kind: 'pglite'; dir: string | null };
  smtp: SmtpConfig | null;
  mailFrom: string;
  cookieSecure: boolean;
  requireVerifiedEmail: boolean;
  sessionTtlMs: number;
  unverifiedTtlMs: number;
  verifyTokenTtlMs: number;
  resetTokenTtlMs: number;
  /** log2(N) de scrypt. Baissé dans les tests seulement. */
  scryptLogN: number;
  /** Multiplie toutes les limites de débit. Relevé dans les tests seulement. */
  rateScale: number;
  awayVoteAfterMs: number;
  /** Un joueur connecté que la partie attend depuis ce délai, sans un geste, est tenu pour absent. */
  idleAfterMs: number;
  waitingTtlMs: number;
  playingTtlMs: number;
  /** Regroupement des enregistrements de partie. */
  saveDelayMs: number;
  /** Une partie sans joueur connecté quitte la mémoire après ce délai (elle reste en base). */
  unloadAfterMs: number;
  heartbeatMs: number;
  logLevel: string;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

/** Réseaux locaux et privés : nginx sur l'hôte ou dans le même réseau Docker. */
export const PRIVATE_NETWORKS = [
  '127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '::1/128', 'fc00::/7', 'fe80::/10',
];

function trustedProxies(raw: string): string[] {
  const v = raw.toLowerCase();
  if (['', 'false', '0', 'no', 'off'].includes(v)) return [];
  if (['true', '1', 'yes', 'on'].includes(v)) return PRIVATE_NETWORKS;
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Lit et valide l'environnement. Lève une erreur lisible qui liste tout ce qui ne va pas. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  // Une variable laissée vide dans le .env équivaut à une variable absente.
  const present = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ''));
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')} : ${i.message}`);
    throw new Error(`Configuration invalide :\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const production = e.NODE_ENV === 'production';
  const requireVerifiedEmail = e.REQUIRE_EMAIL_VERIFICATION ?? production;

  const missing: string[] = [];
  if (production && !e.PUBLIC_URL) missing.push('PUBLIC_URL (adresse publique du jeu)');
  if (production && !e.DATABASE_URL) missing.push('DATABASE_URL (PostgreSQL)');
  if (production && requireVerifiedEmail && !e.SMTP_HOST) {
    missing.push('SMTP_HOST (ou REQUIRE_EMAIL_VERIFICATION=false pour ouvrir sans e-mails)');
  }
  if (e.SMTP_HOST && !e.MAIL_FROM) missing.push('MAIL_FROM (expéditeur des e-mails)');
  if (missing.length) throw new Error(`Configuration incomplète, il manque :\n${missing.map((m) => `  - ${m}`).join('\n')}`);

  const publicUrl = e.PUBLIC_URL ?? 'http://localhost:5173';
  const defaultDist = resolve(import.meta.dirname, '../../web/dist');
  return {
    production,
    host: e.HOST,
    port: e.PORT,
    publicUrl,
    basePath: new URL(publicUrl).pathname.replace(/\/$/, ''),
    origins: [...new Set([new URL(publicUrl).origin, ...e.ALLOWED_ORIGINS])],
    allowLocalOrigins: !production,
    trustedProxies: trustedProxies(e.TRUST_PROXY),
    webDist: e.WEB_DIST ? resolve(e.WEB_DIST) : existsSync(defaultDist) ? defaultDist : null,
    database: e.DATABASE_URL
      ? { kind: 'postgres', url: e.DATABASE_URL, pool: e.DATABASE_POOL }
      : { kind: 'pglite', dir: e.PGLITE_DIR === 'memory' ? null : resolve(e.PGLITE_DIR) },
    smtp: e.SMTP_HOST
      ? {
          host: e.SMTP_HOST,
          port: e.SMTP_PORT,
          secure: e.SMTP_SECURE ?? e.SMTP_PORT === 465,
          requireTls: e.SMTP_REQUIRE_TLS ?? !!e.SMTP_USER,
          ...(e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS ?? '' } : {}),
        }
      : null,
    mailFrom: e.MAIL_FROM ?? 'Angle Mort <dev@localhost>',
    cookieSecure: production,
    requireVerifiedEmail,
    sessionTtlMs: e.SESSION_TTL_DAYS * DAY,
    unverifiedTtlMs: e.UNVERIFIED_TTL_DAYS * DAY,
    verifyTokenTtlMs: 2 * DAY,
    resetTokenTtlMs: 60 * MINUTE,
    scryptLogN: 15,
    rateScale: 1,
    awayVoteAfterMs: e.AWAY_VOTE_AFTER_MS,
    idleAfterMs: LIMITS.idleAfterMs,
    waitingTtlMs: e.WAITING_TTL_MINUTES * MINUTE,
    playingTtlMs: e.PLAYING_TTL_DAYS * DAY,
    saveDelayMs: 250,
    unloadAfterMs: 5 * MINUTE,
    heartbeatMs: 20_000,
    logLevel: e.LOG_LEVEL,
  };
}
