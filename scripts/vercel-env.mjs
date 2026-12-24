#!/usr/bin/env node
// Writes the shop's settings in the form Vercel's settings page takes, ready
// to be pasted there, and says what is still missing:
//
//   npm run vercel:env
//
// Vercel does not read .env.local. Every setting the live shop needs has to be
// added on Vercel as well (Project → Settings → Environment Variables, or the
// box on the import page; both take several lines at once). This writes them to
// vercel.env in this folder. Open it, copy all of it, paste it on Vercel, then
// delete the file: it holds the keys.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { BEFORE_SELLING, REQUIRED, forVercel, missing, settings } from './vercel-settings.mjs';

const values = settings();
const lines = forVercel(values);
const blocking = missing(values, REQUIRED);
const beforeSelling = missing(values, BEFORE_SELLING);
const say = (title, list) => {
  if (!list.length) return;
  console.log(`\n${title}`);
  for (const { name, why } of list) console.log(`  ${name}: ${why}`);
};

if (lines) {
  const file = path.join(process.cwd(), 'vercel.env');
  writeFileSync(file, `${lines}\n`);
  console.log(`${lines.split('\n').length} settings written to ${file}.`);
  console.log('Open it, copy all of it, and paste it into Vercel: Project → Settings → Environment Variables → Bulk editor (on the import page: the box under Environment Variables).');
  console.log('Then delete the file. It holds the keys.');
} else {
  console.log('There is nothing to send yet. Put at least the settings below into .env.vercel (README.md explains each).');
}
say('The shop will not open online until these are set:', blocking);
say('Needed before the first order:', beforeSelling);

process.exit(lines && !blocking.length ? 0 : 1);
