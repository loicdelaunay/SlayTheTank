import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Config } from '../config.ts';
import { AppError } from '../errors.ts';

const DAY = 86_400;

/** Sert le web construit, avec repli sur index.html pour les adresses gérées par l'application (/j/CODE...). */
export async function registerWeb(app: FastifyInstance, { webDist: dist, basePath, publicUrl }: Pick<Config, 'webDist' | 'basePath' | 'publicUrl'>): Promise<void> {
  const enabled = dist !== null && existsSync(join(dist, 'index.html'));
  // Vite écrit des adresses relatives (./build/...) : la page est la même à toutes les adresses du jeu, on les rend donc absolues.
  const page = enabled ? (await readFile(join(dist, 'index.html'), 'utf8')).replaceAll('="./', `="${basePath}/`).replaceAll('content="/icons/', `content="${publicUrl}/icons/`) : '';
  const sendPage = (reply: FastifyReply): FastifyReply => reply.header('cache-control', 'no-cache').type('text/html; charset=utf-8').send(page);
  if (enabled) {
    app.get('/', (_req, reply) => sendPage(reply));
    app.get('/index.html', (_req, reply) => sendPage(reply));
    await app.register(fastifyStatic, {
      root: dist,
      index: false,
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
    const wanted = (req.method === 'GET' || req.method === 'HEAD') && !/^\/(api|ws)(\/|$)/.test(path) && !/\.[a-z0-9]{1,8}$/i.test(path);
    if (!enabled || !wanted) throw new AppError('not-found');
    return sendPage(reply);
  });
}

/**
 * Le code, les images et les musiques portent une empreinte dans leur nom (moustique.1a2b3c4d.webp) : jamais à revérifier. Leur liste
 * garde le sien : toujours à revérifier. Mêmes règles que deploy/nginx/angle-mort.conf.
 */
function cachePolicy(path: string): string {
  if (path.startsWith('/build/') || /^\/assets\/.+\.[0-9a-f]{8}\.(webp|mp3)$/.test(path)) return `public, max-age=${365 * DAY}, immutable`;
  if (path === '/assets/manifest.json') return 'no-cache';
  if (/^\/(assets|fonts|icons)\//.test(path)) return `public, max-age=${DAY}, stale-while-revalidate=${7 * DAY}`;
  return 'no-cache';
}
