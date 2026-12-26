import * as engine from '@angle-mort/engine';
import { existsSync } from 'node:fs';
import { buildApp } from './app.ts';
import { loadConfig, type Config } from './config.ts';
import { openDb, type Db } from './db/db.ts';
import { safeError } from './errors.ts';

/** Un arrêt qui traîne ne doit pas dépasser le délai de Docker et systemd. */
const SHUTDOWN_MS = 9_000;

function readConfig(): Config {
  if (existsSync('.env')) process.loadEnvFile('.env');
  try {
    return loadConfig(process.env);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
}

/** La base démarre souvent en même temps que nous (Docker, redémarrage du VPS) : on lui laisse une minute. */
async function waitForDb(db: Db): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.query('SELECT 1');
      return;
    } catch (err) {
      const { code, message } = safeError(err);
      console.error(`Base de données injoignable (essai ${attempt}) : ${code ?? ''} ${message}`);
      if (attempt === 30) process.exit(1);
      await new Promise((ok) => setTimeout(ok, 2_000));
    }
  }
}

const cfg = readConfig();
const db = await openDb(cfg.database, (err) => console.error('PostgreSQL :', safeError(err).message));
await waitForDb(db);
const app = await buildApp({ cfg, db, engine });
const { log } = app.http;

let stopping = false;
async function stop(reason: string, code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  log.info({ reason }, 'arrêt : enregistrement des parties');
  setTimeout(() => {
    log.error('arrêt trop long, sortie forcée');
    process.exit(1);
  }, SHUTDOWN_MS).unref();
  try {
    await app.close();
    await db.close();
  } catch (err) {
    log.error({ err: safeError(err) }, 'arrêt en échec');
    process.exit(1);
  }
  process.exit(code);
}
process.on('SIGTERM', () => void stop('SIGTERM', 0));
process.on('SIGINT', () => void stop('SIGINT', 0));
// Panne inattendue : l'état en mémoire est douteux. On enregistre, puis le superviseur relance le serveur.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, (err: unknown) => {
    log.error({ err: safeError(err) }, event);
    void stop(event, 1);
  });
}

const port = await app.listen();
log.info(
  { port, publicUrl: cfg.publicUrl, base: cfg.database.kind, smtp: !!cfg.smtp, emailRequis: cfg.requireVerifiedEmail, web: !!cfg.webDist },
  'Angle Mort est prêt',
);
