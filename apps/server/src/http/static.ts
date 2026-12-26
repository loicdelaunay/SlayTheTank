import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '../errors.ts';

const DAY = 86_400;

/** Sert le web construit, avec repli sur index.html pour les adresses gérées par l'application (/j/CODE...). */
export async function registerWeb(app: FastifyInstance, dist: string | null): Promise<void> {
  const enabled = dist !== null && existsSync(join(dist, 'index.html'));
  if (enabled) {
    await app.register(fastifyStatic, {
      root: dist,
      cacheControl: false,
      dotfiles: 'ignore',
      setHeaders(reply, path) {
        const rel = path.slice(dist.length).replaceAll('\\', '/');
        reply.header('cache-control', cachePolicy(rel));
      },
    });
  } else app.log.warn('site construit introuvable (WEB_DIST) : seules l’API et la partie sont servies');

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0] ?? '/';
    const page = (req.method === 'GET' || req.method === 'HEAD') && !/^\/(api|ws)(\/|$)/.test(path) && !/\.[a-z0-9]{1,8}$/i.test(path);
    if (!enabled || !page) throw new AppError('not-found');
    return reply.header('cache-control', 'no-cache').sendFile('index.html');
  });
}

/** Le code porte une empreinte dans son nom ; images, musiques et polices non, elles se revalident. */
function cachePolicy(path: string): string {
  if (path.startsWith('/build/')) return `public, max-age=${365 * DAY}, immutable`;
  if (/^\/(assets|fonts|icons)\//.test(path)) return `public, max-age=${DAY}, stale-while-revalidate=${7 * DAY}`;
  return 'no-cache';
}
