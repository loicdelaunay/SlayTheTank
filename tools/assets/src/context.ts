import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readServiceKey } from './auth.ts';
import type { Asset } from './catalog.ts';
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
  /** Chemin d'un fichier donné en argument, ou undefined s'il n'existe pas. */
  file: (given: string) => string | undefined;
  /** Créé au premier usage : les commandes locales marchent sans clé. */
  google: () => Google;
}

export function createCtx(o: {
  paths: Paths; assets: Asset[]; tracks: TrackDef[]; env: Record<string, string | undefined>;
  out: (line: string) => void; endpoints?: Endpoints; sleep?: Sleep;
}): Ctx {
  const sleep = o.sleep ?? realSleep;
  // « npm run -w » place le processus dans tools/assets et note dans INIT_CWD le dossier d'où l'on a tapé la commande.
  const dirs = [o.env.INIT_CWD, process.cwd()].filter((d) => d !== undefined);
  let google: Google | undefined;
  return {
    paths: o.paths, assets: o.assets, tracks: o.tracks, out: o.out, sleep,
    ledger: Ledger.open(o.paths.ledger, o.env.ASSETS_BUDGET_USD), picks: Picks.open(o.paths.picks),
    file: (given) => dirs.map((d) => resolve(d, given)).find((p) => existsSync(p) && statSync(p).isFile()),
    google: () => {
      if (!google) {
        const key = readServiceKey(o.env.GCP_SA_KEY_B64);
        google = new Google(key, o.env.ASSETS_BUCKET?.trim().replace(/^gs:\/\//, '').replace(/\/+$/, '') || `${key.projectId}-angle-mort`, o.endpoints ?? GOOGLE, sleep);
      }
      return google;
    },
  };
}
