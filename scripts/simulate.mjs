#!/usr/bin/env node
// Starts the pretend printer: the bridge program with no hardware behind it,
// so the whole print dashboard can be tried without a printer.
//
//   npm run simulate -- --server http://localhost:3002 --token printr_bridge_... --printer prt_xxxxxxxx
//
// The token is the part that cannot be guessed, and only the maker can make
// one. The shop writes the whole command out ready to copy: start the shop
// (npm run dev), sign in as the maker, and open /dev/printing. Anything else
// given here is passed on to the bridge: --fault hot (the nozzle runs too hot
// part way through a print), --fault fail (the print stops), --minutes 1.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args[0] === '--') args.shift();
const has = (name) => args.includes(name);

if (!has('--server') || !has('--token')) {
  const shop = process.env.APP_URL || 'http://localhost:3002';
  console.log(`
The pretend printer needs a bridge token, which only the maker can make. The shop gives you the whole command:

  1. Start the shop in one terminal:   npm run dev
  2. Sign in as the maker and open     ${shop}/dev/printing
  3. Copy the command shown there into another terminal and run it.

Then queue something to print as a buyer, and watch it on ${shop}/admin/prints.
`);
  process.exit(1);
}

const bridge = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bridge', 'printr-bridge.mjs');
const child = spawn(process.execPath, [bridge, '--simulate', ...args], { stdio: 'inherit' });
child.on('error', (error) => {
  console.error(`The bridge could not be started: ${error.message}`);
  process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));
