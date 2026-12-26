import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readServiceKey } from './auth.ts';
import type { Asset } from './catalog.ts';
import { UserError } from './errors.ts';
import { GOOGLE, Google, type Endpoints } from './google.ts';
import { realSleep, type Sleep } from './http.ts';
import { Ledger } from './ledger.ts';
import type { TrackDef } from './music.ts';
import { Picks } from './picks.ts';

export interface Paths { work: string; raw: string; ledger: string; picks: string; publicAssets: string }
export const pathsIn = (tool: string, publicAssets: string): Paths => ({
  work: join(tool, 'work'), raw: join(tool, 'work/raw'), ledger: join(tool, 'ledger.json'), picks: join(tool, 'picks.json'), publicAssets,
});

/** Tout ce dont une commande a besoin. Les tests en fabriquent un avec un faux Google et un dossier temporaire. */
export interface Ctx {
  paths: Paths;
  assets: Asset[];
  tracks: TrackDef[];
  ledger: Ledger;
  picks: Picks;
  out: (line: string) => void;
  sleep: Sleep;
  /** Créé au premier usage : les commandes locales marchent sans clé. */
  google: () => Google;
}

export function createCtx(o: {
  paths: Paths; assets: Asset[]; tracks: TrackDef[]; env: Record<string, string | undefined>;
  out: (line: string) => void; endpoints?: Endpoints; sleep?: Sleep;
}): Ctx {
  const sleep = o.sleep ?? realSleep;
  let google: Google | undefined;
  return {
    paths: o.paths, assets: o.assets, tracks: o.tracks, out: o.out, sleep,
    ledger: Ledger.open(o.paths.ledger, o.env.ASSETS_BUDGET_USD), picks: Picks.open(o.paths.picks),
    google: () => {
      if (!google) {
        const key = readServiceKey(o.env.GCP_SA_KEY_B64);
        google = new Google(key, o.env.ASSETS_BUCKET?.trim().replace(/^gs:\/\//, '').replace(/\/+$/, '') || `${key.projectId}-angle-mort`, o.endpoints ?? GOOGLE, sleep);
      }
      return google;
    },
  };
}

/** Une seule commande à la fois touche au registre. Le verrou d'un processus mort est repris. */
export async function withLock<T>(work: string, fn: () => Promise<T>): Promise<T> {
  const path = resolve(work, '.lock');
  mkdirSync(work, { recursive: true });
  if (existsSync(path) && !alive(Number(readFileSync(path, 'utf8')))) rmSync(path, { force: true });
  let fd: number;
  try {
    fd = openSync(path, 'wx');
  } catch {
    throw new UserError(`Une autre commande est en cours. Attendez sa fin (ou supprimez ${path} si ce n’est plus le cas).`);
  }
  try {
    writeSync(fd, String(process.pid));
    closeSync(fd);
    return await fn();
  } finally {
    rmSync(path, { force: true });
  }
}
function alive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e instanceof Error && 'code' in e && e.code === 'EPERM'; }
}
