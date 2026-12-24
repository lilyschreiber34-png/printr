#!/usr/bin/env node
// Copies the shop, and only the shop, into a folder that can be zipped and
// sent to someone:
//
//   npm run handoff                    into printr-handoff, beside this folder
//   npm run handoff -- D:\ Gifts\printr   into a folder of your choosing
//
// What is left out: installed packages and build output (they run `npm install`
// and it all comes back), and everything that is yours alone: the settings file,
// the bridge's settings and work folder, the settings written for Vercel.
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

const here = process.cwd();
const target = path.resolve(process.argv[2] ?? path.join(here, '..', 'printr-handoff'));
if (target === here || here.startsWith(target + path.sep)) {
  console.error('Choose a folder outside the project.');
  process.exit(1);
}

/** Folders that are made again by `npm install`, `npm run dev` or `npm run build`. */
const MADE_AGAIN = new Set(['node_modules', '.next', '.dev', '.vercel', '.scratch', '.git']);
/** Files that hold this computer's settings, keys or test material. Any other .env file than the template counts too. */
const KEPT_HERE = new Set(['vercel.env', 'tsconfig.tsbuildinfo', 'next-env.d.ts', 'printr-bridge.local.json', 'printing.json']);

let files = 0;
const onlyTheShop = (source) => {
  const name = path.basename(source);
  if (MADE_AGAIN.has(name)) return false;
  if (KEPT_HERE.has(name)) return false;
  if (name.startsWith('.env') && name !== '.env.example') return false;
  if (path.dirname(source) === path.join(here, 'bridge') && name === 'work') return false;
  if (statSync(source).isFile()) files++;
  return true;
};

/** True when a folder holds a copy of the shop (and nothing else was put there). */
const isACopy = (folder) => ['package.json', 'README.md', '.env.example', 'bridge/printr-bridge.mjs', 'src/app/layout.tsx'].every((name) => existsSync(path.join(folder, name)));

if (existsSync(target)) {
  // Only ever remove a folder that is a copy of the shop itself.
  if (!isACopy(target)) {
    console.error(`${target} already holds something else. Give an empty folder, or a new name.`);
    process.exit(1);
  }
  rmSync(target, { recursive: true, force: true });
}
mkdirSync(target, { recursive: true });
cpSync(here, target, { recursive: true, filter: onlyTheShop });

console.log(`${files} files copied to ${target}`);
console.log('Zip that folder and send it. They unzip it, run  npm install  then  npm run dev, and read README.md.');
console.log('Nothing of yours went with it: no settings, no keys, no orders, no installed packages.');
