// Database access.
//
// One Postgres dialect everywhere: locally an embedded Postgres (PGlite) with
// zero setup, in production any hosted Postgres via DATABASE_URL. Everything
// lives in its own `printr` schema so the app can share a database with
// other projects without touching their tables.
import { mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Pool, PoolClient, QueryResult as PgQueryResult } from 'pg';
import { env } from '@/env';
import { MIGRATIONS } from './migrations';

export type Row = Record<string, unknown>;

export interface QueryResult<T = Row> {
  rows: T[];
  rowCount: number;
}

export interface Sql {
  /** Run one statement. Use $1, $2, ... placeholders; never interpolate user data. */
  query<T = Row>(text: string, params?: unknown[]): Promise<QueryResult<T>>;
  /** Run several statements atomically. Nested calls become savepoints. */
  tx<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
}

const LOCK_KEY = 8_421_337_002;

function prepare(params?: unknown[]): unknown[] | undefined {
  return params?.map((p) => (p === undefined ? null : p));
}

function normalizeRows(rows: Row[]): Row[] {
  for (const row of rows) {
    for (const key in row) {
      const value = row[key];
      // pg returns timestamps as Date, PGlite as strings. Normalize to ISO.
      if (value instanceof Date) row[key] = value.toISOString();
    }
  }
  return rows;
}

// --- Embedded Postgres (local development) ---------------------------------

interface PgExecutor {
  query(sql: string, params?: unknown[]): Promise<{ rows: Row[]; affectedRows?: number }>;
  exec(sql: string): Promise<{ rows: Row[]; affectedRows?: number }[]>;
}

export class PgliteSql implements Sql {
  constructor(private readonly db: PgExecutor) {}

  async query<T = Row>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
    const p = prepare(params);
    if (p && p.length > 0) {
      const result = await this.db.query(text, p);
      return { rows: normalizeRows(result.rows) as T[], rowCount: result.affectedRows ?? result.rows.length };
    }
    const results = await this.db.exec(text);
    const last = results[results.length - 1];
    return { rows: normalizeRows(last?.rows ?? []) as T[], rowCount: last?.affectedRows ?? 0 };
  }

  async tx<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
    // PGlite's transaction callback receives an object with the same surface.
    return (this.db as unknown as {
      transaction<U>(cb: (t: PgExecutor) => Promise<U>): Promise<U>;
    }).transaction((tx) => fn(new PgliteSql(tx)));
  }
}

// --- Hosted Postgres (production) -------------------------------------------

export class PgSql implements Sql {
  private depth = 0;

  constructor(private readonly client: Pick<PoolClient, 'query'>) {}

  async query<T = Row>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
    const raw = (await this.client.query(text, prepare(params) as never)) as PgQueryResult | PgQueryResult[];
    // A string holding several statements (a migration, say) comes back from a hosted
    // database as one result per statement. The caller wants the last, which is what
    // the built-in database gives too.
    const result = Array.isArray(raw) ? (raw[raw.length - 1] ?? { rows: [], rowCount: 0 }) : raw;
    return { rows: normalizeRows((result.rows ?? []) as Row[]) as T[], rowCount: result.rowCount ?? 0 };
  }

  async tx<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
    const savepoint = `sp${this.depth}`;
    await this.client.query(this.depth === 0 ? 'begin' : `savepoint ${savepoint}`);
    this.depth++;
    try {
      const value = await fn(this);
      this.depth--;
      await this.client.query(this.depth === 0 ? 'commit' : `release savepoint ${savepoint}`);
      return value;
    } catch (err) {
      this.depth--;
      await this.client
        .query(this.depth === 0 ? 'rollback' : `rollback to savepoint ${savepoint}`)
        .catch(() => {});
      throw err;
    }
  }
}

class PgPoolSql implements Sql {
  constructor(private readonly pool: Pool) {}

  query<T = Row>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
    return new PgSql(this.pool).query<T>(text, params);
  }

  async tx<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      return await new PgSql(client).tx(fn);
    } finally {
      client.release();
    }
  }
}

function needsSsl(url: string): boolean {
  const q = url.split('?')[1] ?? '';
  const mode = new URLSearchParams(q).get('sslmode');
  if (mode === 'disable' || mode === 'allow' || mode === 'prefer') return false;
  const host = new URL(url).hostname;
  return !(host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost'));
}

// --- Boot -------------------------------------------------------------------

export async function runMigrations(sql: Sql): Promise<void> {
  await sql.query('create schema if not exists printr');
  await sql.query(
    'create table if not exists migrations (id text primary key, applied_at timestamptz not null default now())',
  );
  const { rows } = await sql.query<{ id: string }>('select id from migrations');
  const applied = new Set(rows.map((r) => r.id));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    await sql.tx(async (tx) => {
      // The lock is released automatically when the transaction ends, so several
      // instances starting at once can't apply the same migration twice.
      await tx.query('select pg_advisory_xact_lock($1)', [LOCK_KEY]);
      const again = await tx.query('select 1 from migrations where id = $1', [migration.id]);
      if (again.rows.length > 0) return;
      await tx.query(migration.sql);
      await tx.query('insert into migrations (id) values ($1)', [migration.id]);
    });
  }
}

/** How to connect to the hosted database: every connection starts in the app's own schema. */
export async function hostedPg(url: string): Promise<{ pg: typeof import('pg').default; config: import('pg').PoolConfig }> {
  const pg = (await import('pg')).default;
  // `date` columns come back as plain 'YYYY-MM-DD' strings rather than Date
  // objects shifted by the local timezone.
  pg.types.setTypeParser(1082, (value) => value);
  return {
    pg,
    config: {
      connectionString: url,
      ssl: needsSsl(url) ? { rejectUnauthorized: false } : undefined,
      options: '-c search_path=printr,public',
    },
  };
}

export const OWN_SCHEMA_FIRST = 'printr, public';

/**
 * Makes sure the app's tables resolve to its own schema before anything is created
 * or read. Some database poolers drop the start-up option that sets the schema, and
 * the app would then quietly use the database's default one, next to everyone else's
 * tables. Rather than that, it refuses to start, and says why.
 */
async function assertOwnSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    const { rows } = (await client.query('show search_path')) as PgQueryResult<{ search_path: string }>;
    const first = String(rows[0]?.search_path ?? '').split(',')[0].trim().replace(/"/g, '');
    if (first !== 'printr') {
      throw new Error(
        'The database connection does not start in the app’s own schema. Use a direct connection or a session pooler (port 5432), not a transaction pooler (port 6543).',
      );
    }
  } finally {
    client.release();
  }
}

async function init(): Promise<Sql> {
  if (env.databaseUrl) {
    const { pg, config } = await hostedPg(env.databaseUrl);
    const pool = new pg.Pool({ ...config, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
    // Setting it again on every new connection costs nothing, and covers poolers that
    // keep a session but dropped the start-up option.
    pool.on('connect', (client) => {
      void client.query(`set search_path = ${OWN_SCHEMA_FIRST}`).catch(() => {});
    });
    pool.on('error', (err) => console.error('[db] idle client error', err));
    await assertOwnSchema(pool);
    const sql = new PgPoolSql(pool);
    await runMigrations(sql);
    rememberClose(() => pool.end());
    return sql;
  }

  const { PGlite } = await import('@electric-sql/pglite');
  // Keep the files out of synced folders (OneDrive/Dropbox lock live database files).
  const dir = env.pgliteDir ?? path.join(os.tmpdir(), 'printr', 'pglite');
  mkdirSync(dir, { recursive: true });
  let db: InstanceType<typeof PGlite>;
  try {
    db = await new PGlite(dir);
    await db.exec('create schema if not exists printr; set search_path = printr, public');
  } catch (cause) {
    // A forced stop or a power cut can leave the folder's log short of its last checkpoint.
    throw new Error(`The local database in ${dir} could not be opened; it may have been cut off while writing. Stop the server and move that folder aside to start again with an empty shop. A shop that takes orders should use a hosted Postgres (DATABASE_URL) instead.`, { cause });
  }
  const sql = new PgliteSql(db);
  await runMigrations(sql);
  // The built-in database only writes its final bookkeeping when it is closed. A server that is
  // killed instead (as on Windows) skips it, and may not open again; see closeDb().
  rememberClose(() => db.close());
  return sql;
}

/** How to shut the open database, kept beside the handle so it survives the development server reloading this file. */
type DbGlobal = { __printrDb?: Promise<Sql>; __printrClose?: () => Promise<unknown> };

function rememberClose(close: () => Promise<unknown>): void {
  (globalThis as unknown as DbGlobal).__printrClose = close;
}

/**
 * Closes the database as it should be closed, with everything written to disk,
 * for a server that is about to stop. The next start opens a clean folder.
 */
export async function closeDb(): Promise<void> {
  const g = globalThis as unknown as DbGlobal;
  g.__printrDb = undefined;
  const close = g.__printrClose;
  g.__printrClose = undefined;
  if (close) await close().catch(() => {});
}

/** Returns the shared database handle, creating and migrating it on first use. */
export function getDb(): Promise<Sql> {
  const g = globalThis as unknown as { __printrDb?: Promise<Sql> };
  if (!g.__printrDb) {
    g.__printrDb = init().catch((err) => {
      g.__printrDb = undefined;
      throw err;
    });
  }
  return g.__printrDb;
}

// --- Small helpers used across data-access code ------------------------------

/** Serialize a value for a jsonb parameter. */
export function jsonb(value: unknown): string {
  return JSON.stringify(value ?? null);
}

/** Parse a jsonb column that came back as a string. */
export function fromJson<T>(value: unknown, fallback: T): T {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export function asString(value: unknown): string | null {
  return value == null ? null : String(value);
}

export function asInt(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function asBool(value: unknown): boolean {
  return value === true || value === 't' || value === 'true' || value === 1;
}
