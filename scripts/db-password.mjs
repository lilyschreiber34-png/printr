// Saves the live database's password into .env.vercel, without the password
// ever being shown, and only once the database has accepted it.
//
//   npm run db:password
//
// For after the database password has been reset (Supabase: Project settings →
// Database → Reset database password) or when the saved one is refused. Paste
// the new password when asked: nothing appears as it goes in, and nothing is
// saved unless the database lets us in with it. Afterwards, to try the whole
// shop against it:  npm run selftest -- --hosted
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const FILE = path.join(process.cwd(), '.env.vercel');
if (!existsSync(FILE)) {
  console.error(`There is no ${path.basename(FILE)} in this folder yet. Copy .env.example to it and put the database address in first (DATABASE_URL=...).`);
  process.exit(1);
}

const text = readFileSync(FILE, 'utf8');
const lines = text.split(/(?<=\n)/);
const at = lines.findLastIndex((line) => /^DATABASE_URL=/.test(line));
const saved = at === -1 ? '' : (lines[at] ?? '').slice('DATABASE_URL='.length).trim().replace(/^["']|["']$/g, '');
const parts = saved.match(/^([^:]+):\/\/([^:@/]+)(?::[^@]*)?@(\S+)$/);
if (!parts) {
  console.error('The DATABASE_URL line does not look like a database address yet. It should be like');
  console.error('  postgresql://postgres.<project reference>:<password>@<host>:5432/postgres');
  console.error('Supabase shows it, with [YOUR-PASSWORD] in place of the password, under Connect → Session pooler.');
  process.exit(1);
}
const [, scheme, user, rest] = parts;

const asked = await new Promise((resolve) => {
  if (!process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, terminal: false });
    rl.once('line', (line) => {
      rl.close();
      resolve(line.trim());
    });
    return;
  }
  process.stdout.write(`Paste the password for ${user.replace(/^postgres\.[a-z0-9]+$/, 'postgres.<project reference>')} (nothing is shown as it goes in), then press Enter: `);
  let typed = '';
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.resume();
  const finish = (password) => {
    process.stdin.setRawMode(false);
    process.stdin.pause();
    process.stdin.removeAllListeners('data');
    process.stdout.write('\n');
    resolve(password);
  };
  process.stdin.on('data', (chunk) => {
    for (const key of chunk.replace(/\u001b\[[0-9;]*[A-Za-z~]/g, '')) {
      if (key === '\r' || key === '\n') return finish(typed);
      if (key === '\u0003') process.exit(130);
      typed = key === '\u007f' || key === '\b' ? typed.slice(0, -1) : typed + key;
    }
  });
});

if (!asked) {
  console.error('Nothing was given, so nothing has changed.');
  process.exit(1);
}

// Exactly how the shop connects: encrypted off this computer, in its own schema.
const address = `${scheme}://${user}:${encodeURIComponent(asked)}@${rest}`;
const pg = (await import('pg')).default;
const client = new pg.Client({ connectionString: address, ssl: { rejectUnauthorized: false }, options: '-c search_path=printr,public', connectionTimeoutMillis: 20000 });
try {
  await client.connect();
  await client.query('select 1');
  await client.end();
} catch (error) {
  const reason = String(error?.message ?? error).replace(/postgres(?:ql)?:\/\/\S+/g, '<address>').replace(/aws-[a-z0-9-]+\.pooler\.supabase\.com/g, '<host>');
  console.error(`The database did not accept that (${reason}). Nothing has been saved.`);
  console.error('Reset the password again where the database lives, copy the new one straight from there, and run this again.');
  console.error('It is the database password, not the password of the account on supabase.com.');
  process.exit(1);
}

lines[at] = `DATABASE_URL=${address}\n`;
writeFileSync(FILE, lines.join(''));
console.log('The database accepted the password. It is saved in .env.vercel.');
console.log('To try the whole shop against that database:  npm run selftest -- --hosted');
process.exit(0);
