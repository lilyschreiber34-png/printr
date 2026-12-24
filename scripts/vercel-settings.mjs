// What Vercel needs to know about the shop, in one place, for vercel.mjs and
// vercel-env.mjs. It is the same list as .env.example, without the ones that
// only matter on this computer.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Without these the shop answers "Not set up yet" to everyone, so putting it online is pointless. */
export const REQUIRED = [
  { name: 'DATABASE_URL', why: 'the address of a hosted Postgres (Neon, Supabase and Vercel Postgres all have a free tier). The built-in database does not survive on Vercel.' },
  { name: 'SIGNAL_SECRET', why: 'any long random string. Make one with: openssl rand -hex 32' },
  { name: 'EMAIL_TRANSPORT', why: 'smtp (any mailbox that allows it), resend (needs a domain of your own), or none to send nothing on purpose. Without email nobody can confirm an address or reset a password.' },
];

/** Needed before orders can be taken, though the site itself opens without them. */
export const BEFORE_SELLING = [
  { name: 'MAKER_EMAILS', why: 'whose account runs the shop' },
  { name: 'STRIPE_SECRET_KEY', why: 'from dashboard.stripe.com/apikeys. Until it is there, nobody can pay.' },
  { name: 'STRIPE_WEBHOOK_SECRET', why: 'from the webhook endpoint pointed at https://<the shop>/api/webhooks/stripe, so a payment is confirmed even if the buyer closes the tab.' },
];

/** Everything else the site reads. Each is sent only when it has a value. */
export const OPTIONAL = [
  'APP_URL',
  'SHOP_NAME',
  'SUPPORT_EMAIL',
  'LEGAL_ENTITY',
  'LEGAL_JURISDICTION',
  'EMAIL_FROM',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'RESEND_API_KEY',
  'ALERT_NTFY_URL',
];

/** For this computer only: never sent to Vercel with the rest. */
const KEPT_HERE = ['PGLITE_DIR', 'VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID'];

/** One settings file as plain values, with the quotes taken off. Nothing when there is no such file. */
function fileValues(name) {
  const values = {};
  const file = path.join(process.cwd(), name);
  if (existsSync(file)) {
    for (const [, key, value] of readFileSync(file, 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)) {
      const text = value.trim();
      const quoted = text.match(/^["'](.*)["']$/);
      values[key] = quoted ? quoted[1] : text;
    }
  }
  return values;
}

/**
 * The live shop's settings as plain values: .env.local, covered by .env.vercel
 * (the file that is only for the live shop), covered by the environment.
 */
export function settings() {
  const values = { ...fileValues('.env.local'), ...fileValues('.env.vercel') };
  for (const [key, value] of Object.entries(process.env)) if (value) values[key] = value;
  return values;
}

/** The settings that go to Vercel, each with its value: only those that have one, and never the ones kept here. */
export function forVercelList(values) {
  const names = [...REQUIRED, ...BEFORE_SELLING].map((item) => item.name).concat(OPTIONAL);
  return names.filter((name) => !KEPT_HERE.includes(name) && values[name]).map((name) => [name, String(values[name])]);
}

/** The same settings in the form Vercel's settings page takes: one NAME="value" per line. */
export function forVercel(values) {
  return forVercelList(values)
    .map(([name, value]) => `${name}="${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`)
    .join('\n');
}

/** Which of a list are empty, with the one line that says what each is for. */
export function missing(values, list) {
  const empty = list.filter((item) => !values[item.name]);
  // The email service needs its own server or key, whichever kind it is. Sending nothing at all is a choice, not a gap.
  const transport = values.EMAIL_TRANSPORT;
  if ((transport === 'smtp' || transport === 'resend') && list.some((item) => item.name === 'EMAIL_TRANSPORT')) {
    const credential = transport === 'smtp' ? 'SMTP_HOST' : 'RESEND_API_KEY';
    if (!values[credential]) empty.push({ name: credential, why: `needed by EMAIL_TRANSPORT=${transport}` });
  }
  return empty;
}
