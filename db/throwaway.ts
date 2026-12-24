// The production code path, for the self-test. It opens one connection to the hosted
// database at a URL and applies the migrations, and it keeps everything the test does
// inside a transaction that only this file ends. So the test can be pointed at any
// database, and it leaves nothing behind in it: not even if it crashes half-way, because
// a connection that goes away takes its unfinished transaction with it.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { PoolClient } from 'pg';
import { OWN_SCHEMA_FIRST, PgSql, hostedPg, runMigrations, type QueryResult, type Row, type Sql } from './index';

/**
 * Statements on one connection inside a transaction that stays open. Each statement, and
 * each transaction the app asks for, gets a savepoint of its own, so it succeeds or fails
 * on its own exactly as it would on an ordinary connection. Nothing the app does can
 * commit: its "begin", "commit" and "rollback" never reach the database, because this is
 * the handle those go through.
 */
class SavepointSql implements Sql {
  /** Unrelated calls take it in turn, so one's savepoint cannot end up inside another's. */
  private turn: Promise<unknown> = Promise.resolve();
  /** Set while a call from this handle is in progress, so work started inside it is known to belong to it. */
  private readonly within = new AsyncLocalStorage<SavepointSql>();
  private count = 0;

  constructor(private readonly client: Pick<PoolClient, 'query'>) {}

  query<T = Row>(text: string, params?: unknown[]): Promise<QueryResult<T>> {
    return this.isolated(() => new PgSql(this.client).query<T>(text, params));
  }

  tx<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
    return this.isolated(() => fn(this));
  }

  private isolated<T>(fn: () => Promise<T>): Promise<T> {
    // Asked for from inside a call (a statement inside one of the app's transactions): it is
    // part of that call, nested under it, and must not wait for the call to finish.
    if (this.within.getStore() === this) return this.inSavepoint(fn);
    const run = this.turn.then(() => this.within.run(this, () => this.inSavepoint(fn)));
    this.turn = run.catch(() => {});
    return run;
  }

  private async inSavepoint<T>(fn: () => Promise<T>): Promise<T> {
    const name = `selftest_${++this.count}`;
    await this.client.query(`savepoint ${name}`);
    try {
      const value = await fn();
      await this.client.query(`release savepoint ${name}`);
      return value;
    } catch (err) {
      // Undo only this attempt, then hand the failure back, as a rolled-back statement would.
      await this.client.query(`rollback to savepoint ${name}`).catch(() => {});
      await this.client.query(`release savepoint ${name}`).catch(() => {});
      throw err;
    }
  }
}

/** For the self-test: the hosted-database code path, with nothing kept when `done` is called. */
export async function openThrowawayHostedSql(url: string): Promise<{ sql: Sql; done: () => Promise<void> }> {
  const { pg, config } = await hostedPg(url);
  const client = new pg.Client(config);
  await client.connect();
  await client.query(`set search_path = ${OWN_SCHEMA_FIRST}`);
  await client.query('begin');
  const sql = new SavepointSql(client);
  await runMigrations(sql);
  return {
    sql,
    done: async () => {
      await client.query('rollback');
      await client.end();
    },
  };
}
