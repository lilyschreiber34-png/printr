#!/usr/bin/env node
// Puts the shop online on Vercel from this folder, at a free address such as
// https://printr.vercel.app, and sends it its settings. Vercel's own tool does
// the work; this checks that the settings a live shop cannot run without are
// in .env.vercel (or .env.local), then runs it.
//
//   npm run vercel              puts this folder online. The first time, it asks you to sign in (a free account) and to name the project.
//   npm run vercel -- --dry     shows what it would do and what is missing, without going online.
//
// The settings have to be on Vercel too, not only here. This sends the ones
// that have a value to the project's production environment first, one at a
// time, each through a pipe so that no key is ever typed on a command line.
// `npm run vercel:env` writes the same out ready to paste, for anyone who would
// rather do it by hand. README.md has the whole picture, including what has and
// has not been tried from here.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { BEFORE_SELLING, REQUIRED, forVercelList, missing, settings } from './vercel-settings.mjs';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const values = settings();

const blocking = missing(values, REQUIRED);
if (blocking.length) {
  console.log('The shop would open with "Not set up yet". These are still missing (put them in .env.vercel):');
  for (const { name, why } of blocking) console.log(`  ${name}: ${why}`);
  console.log('\nFill them in, then run this again.');
  process.exit(1);
}
const beforeSelling = missing(values, BEFORE_SELLING);
if (beforeSelling.length) {
  console.log('The site will open, but orders cannot be taken until these are set:');
  for (const { name, why } of beforeSelling) console.log(`  ${name}: ${why}`);
  console.log();
}

// Keys for this computer only, if they are in the settings: they never leave it except to Vercel's own tool.
// Only plain letters and numbers may go on a command line, where a shell would read the rest.
const { VERCEL_TOKEN: token, VERCEL_TEAM_ID: team, VERCEL_PROJECT_ID: project } = values;
const plain = (value) => !value || /^[\w-]+$/.test(value);
if (![token, team, project].every(plain)) {
  console.error('VERCEL_TOKEN, VERCEL_TEAM_ID and VERCEL_PROJECT_ID should be the plain codes Vercel gives, with no spaces or symbols.');
  process.exit(1);
}
const access = [...(token ? ['--token', token] : []), ...(team ? ['--scope', team] : [])];

/** One command through Vercel's tool, shown as it runs. Stops the script if it did not finish. */
const run = (command, options = {}) => {
  console.log(`\n> npx --yes ${command.join(' ')}\n`);
  const result = spawnSync('npx', ['--yes', ...command], { stdio: 'inherit', shell: true, ...options });
  if (result.error || result.status !== 0) {
    console.error('\nVercel did not finish. The lines above say why; README.md has the steps by hand.');
    process.exit(result.status || 1);
  }
};

const linking = !existsSync(path.join(process.cwd(), '.vercel', 'project.json'));
// The first time: say which Vercel project this folder is. Without a project id, Vercel asks for a name.
if (linking) {
  if (dry) console.log(`Would run:  npx --yes vercel link --yes ${project ? `--project ${project} ` : ''}(the first time only)`);
  else run(['vercel', 'link', '--yes', ...(project ? ['--project', project] : []), ...access]);
}

// The settings, each fed to Vercel's tool through a pipe: nothing secret is ever put on a command line,
// and nothing is printed of what was sent. A setting already on Vercel is replaced.
const sent = forVercelList(values);
if (dry) console.log(`Would send ${sent.length} settings to the project's production environment: ${sent.map(([name]) => name).join(', ')}`);
else {
  console.log(`\nSending ${sent.length} settings to Vercel (production)…`);
  for (const [name, value] of sent) {
    if (!/^[A-Z0-9_]+$/.test(name)) {
      console.error(`  ${name}: not a name Vercel can take. Nothing was sent for it.`);
      process.exit(1);
    }
    const result = spawnSync('npx', ['--yes', 'vercel', 'env', 'add', name, '--environment', 'production', '--force', '--yes', ...access], { input: `${value}\n`, encoding: 'utf8', shell: true });
    if (result.error || result.status !== 0) {
      // The tool's own complaint, with the value cut out should it ever repeat it.
      const said = `${result.stdout ?? ''}${result.stderr ?? ''}`.split('\n').filter((line) => line.trim() && !line.includes(value)).slice(-6).join('\n');
      console.error(`  ${name}: Vercel did not take it.${said ? `\n${said}` : ''}`);
      process.exit(result.status || 1);
    }
    console.log(`  ${name}: sent`);
  }
}

if (dry) {
  console.log('\nWould run:  npx --yes vercel --prod --yes');
  console.log('\nNothing was sent anywhere. Run  npm run vercel  to do it for real.');
  process.exit(0);
}
run(['vercel', '--prod', '--yes', ...access]);
console.log('\nThe address is in the lines above. Open it, sign up with the maker’s address, and confirm it from the email to open /admin.');
