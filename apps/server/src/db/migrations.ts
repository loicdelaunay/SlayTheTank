import type { Db } from './db.ts';

/**
 * Migrations SQL numérotées, appliquées dans l'ordre au démarrage. Elles vivent dans ce fichier pour
 * partir avec le serveur empaqueté. Ne jamais modifier une migration déjà livrée : en ajouter une.
 */
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'comptes',
    sql: `
      CREATE TABLE users (
        id text PRIMARY KEY,
        email text NOT NULL,
        email_verified_at timestamptz,
        name text NOT NULL,
        name_key text NOT NULL,
        password_hash text NOT NULL,
        lang text NOT NULL CHECK (lang IN ('fr', 'en')),
        terms_accepted_at timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT users_email_unique UNIQUE (email),
        CONSTRAINT users_name_unique UNIQUE (name_key)
      );
      CREATE INDEX users_unverified ON users (created_at) WHERE email_verified_at IS NULL;

      CREATE TABLE sessions (
        token_hash text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_used_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX sessions_user ON sessions (user_id);
      CREATE INDEX sessions_expiry ON sessions (expires_at);

      CREATE TABLE email_tokens (
        token_hash text PRIMARY KEY,
        user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('verify', 'reset')),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL
      );
      CREATE INDEX email_tokens_user ON email_tokens (user_id, kind);
      CREATE INDEX email_tokens_expiry ON email_tokens (expires_at);
    `,
  },
  {
    id: 2,
    name: 'progression',
    sql: `
      CREATE TABLE tank_progress (
        user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        tank text NOT NULL,
        runs integer NOT NULL DEFAULT 0,
        wins integer NOT NULL DEFAULT 0,
        best integer NOT NULL DEFAULT -1,
        unlocked integer NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, tank)
      );

      CREATE TABLE collection_items (
        user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('card', 'relic', 'enemy', 'potion')),
        item_id text NOT NULL,
        first_seen_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, kind, item_id)
      );

      -- Une ligne par joueur et par partie. players garde l'id des coéquipiers pour pouvoir effacer
      -- leur pseudo s'ils suppriment leur compte ; cet id ne sort jamais du serveur.
      CREATE TABLE run_history (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        run_id text NOT NULL,
        user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        ended_at timestamptz NOT NULL DEFAULT now(),
        won boolean NOT NULL,
        abandoned boolean NOT NULL,
        difficulty integer NOT NULL,
        act integer NOT NULL,
        floor integer NOT NULL,
        duration_sec integer NOT NULL,
        tank text NOT NULL,
        players jsonb NOT NULL,
        deck jsonb NOT NULL,
        relics jsonb NOT NULL,
        stats jsonb NOT NULL,
        killed_by text,
        unlocked integer,
        CONSTRAINT run_history_once UNIQUE (run_id, user_id)
      );
      CREATE INDEX run_history_user ON run_history (user_id, id DESC);
      CREATE INDEX run_history_players ON run_history USING gin (players jsonb_path_ops);
    `,
  },
  {
    id: 3,
    name: 'salons',
    sql: `
      -- Miroir des salons en mémoire : une ligne contient tout ce qu'il faut pour reprendre après un
      -- redémarrage. run_state est en json (pas jsonb) pour garder l'ordre des clés de l'état.
      CREATE TABLE lobbies (
        code text PRIMARY KEY,
        visibility text NOT NULL,
        difficulty integer NOT NULL,
        max_players integer NOT NULL,
        status text NOT NULL CHECK (status IN ('waiting', 'playing', 'ended')),
        host_id text NOT NULL,
        members jsonb NOT NULL,
        kicked jsonb NOT NULL DEFAULT '[]',
        run_id text,
        run_state json,
        rev integer NOT NULL DEFAULT 0,
        played_ms double precision NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        active_at timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
  {
    id: 4,
    name: 'experience',
    sql: `
      ALTER TABLE tank_progress ADD COLUMN xp integer NOT NULL DEFAULT 0;
      -- Ce que la partie a rapporté (RunProgress), gardé tel quel pour le remontrer à l'identique au joueur qui revient.
      -- Vide pour les parties d'avant l'expérience.
      ALTER TABLE run_history ADD COLUMN progress jsonb;
    `,
  },
  {
    id: 5,
    name: 'combat-en-millimetres',
    sql: `
      -- Le blindage et la PEN passent en millimètres : une partie commencée avec l'ancienne échelle ne peut pas continuer.
      DELETE FROM lobbies WHERE status = 'playing';
    `,
  },
];

/** Applique les migrations manquantes. Renvoie les numéros appliqués. */
export async function migrate(db: Db, list = MIGRATIONS): Promise<number[]> {
  await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    id integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
  const applied: number[] = [];
  for (const m of list) {
    const done = await db.tx(async (q) => {
      // Deux serveurs lancés en même temps ne migrent pas ensemble.
      await q.query('SELECT pg_advisory_xact_lock(7203511)');
      if ((await q.query('SELECT 1 FROM schema_migrations WHERE id = $1', [m.id])).length) return false;
      for (const statement of splitSql(m.sql)) await q.query(statement);
      await q.query('INSERT INTO schema_migrations (id, name) VALUES ($1, $2)', [m.id, m.name]);
      return true;
    });
    if (done) applied.push(m.id);
  }
  return applied;
}

/** Découpe un script en instructions (nos migrations n'ont ni corps de fonction ni « ; » dans un texte). */
function splitSql(sql: string): string[] {
  return sql
    .replace(/^\s*--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}
