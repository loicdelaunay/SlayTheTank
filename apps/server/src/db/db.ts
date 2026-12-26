import type { Config } from '../config.ts';

/** Requêtes paramétrées ($1, $2...). Les colonnes json/jsonb reviennent décodées, les timestamptz en Date. */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** Petite interface commune à PostgreSQL (production) et PGlite (développement, tests). */
export interface Db extends Queryable {
  /** Exécute `fn` dans une transaction : validée si elle aboutit, annulée si elle lève. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  /** Script de plusieurs instructions, sans paramètre (migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

export async function openDb(cfg: Config['database'], onError: (err: Error) => void): Promise<Db> {
  if (cfg.kind === 'pglite') return openPglite(cfg.dir);
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: cfg.url,
    max: cfg.pool,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    application_name: 'angle-mort',
  });
  // Une connexion inactive qui tombe (redémarrage de PostgreSQL) ne doit pas arrêter le serveur.
  pool.on('error', onError);
  return {
    query: async <T>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as T[],
    exec: async (sql) => void (await pool.query(sql)),
    async tx(fn) {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query('BEGIN');
        const out = await fn({
          query: async <T>(sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows as T[],
        });
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch((e: Error) => (broken = e));
        throw err;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

/** Base embarquée. `dir` null = en mémoire. */
export async function openPglite(dir: string | null): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dir) {
    const { mkdir } = await import('node:fs/promises');
    await mkdir(dir, { recursive: true });
  }
  const lite = dir ? await PGlite.create(dir) : await PGlite.create();
  return {
    query: async <T>(sql: string, params: unknown[] = []) => (await lite.query<T>(sql, params)).rows,
    exec: async (sql) => void (await lite.exec(sql)),
    tx: (fn) =>
      lite.transaction((t) =>
        fn({ query: async <T>(sql: string, params: unknown[] = []) => (await t.query<T>(sql, params)).rows }),
      ),
    close: () => lite.close(),
  };
}

/** Nom de la contrainte d'unicité violée, ou null si l'erreur est autre. */
export function uniqueViolation(err: unknown): string | null {
  if (typeof err !== 'object' || err === null) return null;
  const { code, constraint } = err as { code?: unknown; constraint?: unknown };
  return code === '23505' ? (typeof constraint === 'string' ? constraint : '') : null;
}
