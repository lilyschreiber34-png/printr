// Brings the shop's database up to date without starting the site:
//
//   npm run db:migrate
//
// The site does this for itself every time it starts, so this is only for
// looking at a database by hand, or for a new hosted one a moment before the
// first visitor arrives. It uses whatever database the settings point to
// (.env.local, or DATABASE_URL in the environment) and only ever adds what is
// missing.
//
// With the built-in database on this computer, stop the site first (npm run
// stop): two programs cannot safely open the same database folder.
import { loadSettings } from './settings.mts';

loadSettings();

const { getDb, closeDb } = await import('../src/db/index');
const { MIGRATIONS } = await import('../src/db/migrations');

const db = await getDb();
const { rows } = await db.query<{ id: string }>('select id from migrations');
const applied = new Set(rows.map((row) => row.id));
const missing = MIGRATIONS.filter((migration) => !applied.has(migration.id)).map((migration) => migration.id);
await closeDb();

const place = process.env.DATABASE_URL ? 'the hosted database' : 'the database on this computer';
if (missing.length > 0) {
  console.error(`${missing.length} of ${MIGRATIONS.length} changes are still missing from ${place}: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`Up to date ${place === 'the hosted database' ? 'on the hosted database' : 'on this computer'}, with ${MIGRATIONS.length} changes in place.`);
// The connection would otherwise keep this process waiting.
process.exit(0);
