// Makes an account the maker of this shop, from the server's own terminal:
//
//   npm run maker -- you@example.com
//
// Normally this is not needed: an account whose address is on the maker list
// (MAKER_EMAILS) becomes the maker as soon as it confirms its address by
// clicking the link in the email. This is the way round that for a shop whose
// email has not been set up yet. It only works where the shop's database is,
// so it is something only whoever runs the server can do.
//
// 1. Sign up on the site with the maker's address (that sets the password).
// 2. Stop the site (npm run stop) if it keeps its database on this computer,
//    then run this command. A shop on a hosted database (DATABASE_URL) can
//    keep running: this works from anywhere that has the settings.
// 3. Start the site again, sign in, and set up two-factor login when the
//    maker pages ask for it.
import { loadSettings } from './settings.mts';

// The same settings file the site reads, so this talks to the same database.
loadSettings();

const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Give the maker’s email address:  npm run maker -- you@example.com');
  process.exit(1);
}

const { getDb } = await import('../src/db/index');
const db = await getDb();
const { rows } = await db.query<{ email: string; role: string }>(
  `update users set role = 'maker', email_verified_at = coalesce(email_verified_at, now()), updated_at = now()
   where email = $1 and banned_at is null
   returning email, role`,
  [email],
);

if (rows.length === 0) {
  const { rows: accounts } = await db.query<{ banned_at: string | null }>('select banned_at from users where email = $1', [email]);
  console.error(accounts.length ? `${email} cannot run the shop: that account is banned.` : `There is no account for ${email} yet. Sign up on the site with that address first, then run this again.`);
  process.exit(1);
}
console.log(`${rows[0].email} now runs this shop. Sign in and set up two-factor login to open the maker pages.`);
// The database connection would otherwise keep this process waiting.
process.exit(0);
