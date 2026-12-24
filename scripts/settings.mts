// Reads the site's settings file (.env.local) the way the site itself reads
// it, so a command run from this folder talks to the same database and the
// same shop.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Everything in .env.local, with the quotes taken off. Nothing when there is no such file. */
export function fileSettings(): Record<string, string> {
  const file = path.resolve(process.cwd(), '.env.local');
  if (!existsSync(file)) return {};
  const values: Record<string, string> = {};
  for (const [, key, value] of readFileSync(file, 'utf8').matchAll(/^([A-Z0-9_]+)=(.*)$/gm)) {
    const text = value.trim();
    const quoted = text.match(/^["'](.*)["']$/);
    values[key] = quoted ? quoted[1] : text;
  }
  return values;
}

/** Copies the file's settings into this process. A value already set in the environment wins. */
export function loadSettings(): void {
  for (const [key, value] of Object.entries(fileSettings())) process.env[key] ??= value;
}
