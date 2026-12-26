import type { FastifyInstance } from 'fastify';
import type { Config } from '../config.ts';
import { AppError } from '../errors.ts';
import { originAllowed } from './network.ts';

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Politique de contenu : tout vient de chez nous. Seuls les attributs style (positions animées, SVG) sont tolérés en ligne. */
export function contentPolicy(cfg: Pick<Config, 'origins' | 'production' | 'publicUrl'>): string {
  // 'self' ne couvre pas ws(s):// dans tous les navigateurs.
  const sockets = cfg.origins.map((o) => o.replace(/^http/, 'ws'));
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    `connect-src 'self' ${sockets.join(' ')}`,
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(cfg.production && cfg.publicUrl.startsWith('https:') ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** En-têtes de sécurité de toutes les réponses. */
export function registerSecurity(app: FastifyInstance, cfg: Config): void {
  const csp = contentPolicy(cfg);
  const https = cfg.publicUrl.startsWith('https:');

  app.addHook('onRequest', async (_req, reply) => {
    reply.headers({
      'content-security-policy': csp,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-resource-policy': 'same-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      // Cet en-tête vaut pour tout le domaine : dans un dossier, il n'appartient pas au jeu de le décider.
      ...(cfg.production && https && !cfg.basePath ? { 'strict-transport-security': 'max-age=15552000' } : {}),
    });
  });
}

/**
 * Règles des routes /api. À poser dans le greffon qui les déclare, pas selon l'adresse demandée : celle-ci peut s'écrire
 * autrement (/%61pi) et atteindre quand même la route.
 */
export function guardApi(api: FastifyInstance, cfg: Config): void {
  api.addHook('onRequest', async (req, reply) => {
    reply.header('cache-control', 'no-store');
    if (SAFE.has(req.method)) return;
    // Anti-CSRF : un formulaire d'un autre site ne peut ni poser cet en-tête, ni cacher son origine.
    if (req.headers['x-am'] !== '1') throw new AppError('forbidden');
    if (req.headers.origin !== undefined && !originAllowed(req.headers.origin, cfg)) throw new AppError('forbidden');
  });
}
