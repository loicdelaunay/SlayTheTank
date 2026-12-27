import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Ctx } from './context.ts';
import { UserError } from './errors.ts';
import { writeAtomic, writeJson } from './files.ts';
import { inspect, render } from './images.ts';
import { localTakes } from './jobs.ts';
import { at, isRecord } from './json.ts';
import { loopFits, mp3Seconds } from './mp3.ts';
import { FAMILIES, SPECS } from './style.ts';

export interface ManifestImage { src: string; w: number; h: number }
export interface ManifestTrack { src: string; loopStart?: number; loopEnd?: number }
export interface Manifest { images: Record<string, ManifestImage>; music: Record<string, ManifestTrack> }

const URL_ROOT = '/assets/';
const digest = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex').slice(0, 8);
/** Ne touche qu'aux fichiers que cet outil a pu écrire : <famille>/<id>.<empreinte>.webp|mp3. */
const OURS = /\.[0-9a-f]{8}\.(webp|mp3)$/;

function readManifest(path: string): Manifest {
  if (!existsSync(path)) return { images: {}, music: {} };
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
  if (!isRecord(raw)) throw new UserError(`Manifeste illisible : ${path}. Supprimez-le ou restaurez-le depuis git.`);
  return { images: (at(raw, 'images') ?? {}) as Manifest['images'], music: (at(raw, 'music') ?? {}) as Manifest['music'] };
}

/**
 * Transforme les prises choisies en fichiers servis par le jeu. L'empreinte dans le nom permet un cache
 * illimité et rend la commande idempotente : mêmes choix, mêmes octets, mêmes fichiers.
 */
export async function publish(ctx: Ctx): Promise<Manifest> {
  const root = ctx.paths.publicAssets, before = readManifest(join(root, 'manifest.json')), next: Manifest = { images: {}, music: {} };
  const known = new Map(ctx.assets.map((a) => [a.key, a])), tracks = new Set(ctx.tracks.map((t) => `music/${t.id}`));
  const put = (name: string, data: Uint8Array): string => {
    const path = join(root, name);
    if (!existsSync(path)) writeAtomic(path, data);
    return URL_ROOT + name;
  };
  let bytes = 0, kept = 0;
  const problems: string[] = [];
  for (const [key, pick] of [...ctx.picks.picks].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const asset = known.get(key), isTrack = tracks.has(key), id = key.slice(key.indexOf('/') + 1);
    if (!asset && !isTrack) { problems.push(`${key} n’existe plus dans le jeu : choix ignoré`); continue; }
    const take = localTakes(ctx, key).find((t) => t.take === pick.take);
    if (!take) {
      // Source absente de cette machine : on garde ce qui est déjà en ligne plutôt que de le retirer.
      const old = isTrack ? before.music[id] : before.images[key];
      if (old && existsSync(join(root, old.src.slice(URL_ROOT.length)))) { if ('w' in old) next.images[key] = old; else next.music[id] = old; kept++; } else problems.push(`${key} : prise ${pick.take} absente, lancez « fetch --again »`);
      continue;
    }
    if (isTrack) {
      const data = readFileSync(take.path), seconds = mp3Seconds(data);
      if (!seconds) { problems.push(`${key} : fichier audio illisible`); continue; }
      const loop = pick.loop && loopFits(pick.loop, seconds) ? pick.loop : undefined;
      if (pick.loop && !loop) problems.push(`${key} : la boucle ${pick.loop.join('-')} sort du morceau (${seconds.toFixed(1)} s), publié sans elle : il recommencera du début`);
      next.music[id] = { src: put(`${key}.${digest(data)}.mp3`, data), ...(loop && { loopStart: loop[0], loopEnd: Math.min(loop[1], seconds) }) };
      bytes += data.length;
    } else if (asset) {
      const spec = SPECS[asset.family], check = await inspect(take.path, spec);
      if (check.blocking) { problems.push(`${key} : ${check.issues.join(', ')}, non publiée (le dessin provisoire reste affiché)`); continue; }
      const img = await render(take.path, spec, !!pick.flip, pick.patch);
      next.images[key] = { src: put(`${key}.${digest(img.data)}.webp`, img.data), w: img.w, h: img.h };
      bytes += img.data.length;
    }
  }
  writeJson(join(root, 'manifest.json'), next);

  const live = new Set([...Object.values(next.images), ...Object.values(next.music)].map((v) => v.src.slice(URL_ROOT.length)));
  let removed = 0;
  for (const dir of [...FAMILIES, 'music']) {
    const path = join(root, dir);
    if (existsSync(path) && statSync(path).isDirectory()) for (const f of readdirSync(path)) if (OURS.test(f) && !live.has(`${dir}/${f}`)) { rmSync(join(path, f)); removed++; }
  }
  const n = Object.keys(next.images).length, m = Object.keys(next.music).length;
  ctx.out(`Publié : ${n} images sur ${ctx.assets.length}, ${m} musiques sur ${ctx.tracks.length}, ${(bytes / 1e6).toFixed(1).replace('.', ',')} Mo traités${kept ? `, ${kept} conservés tels quels` : ''}${removed ? `, ${removed} anciens fichiers retirés` : ''}.`);
  problems.forEach((p) => ctx.out(`  ${p}`));
  return next;
}
