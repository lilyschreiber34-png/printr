// The shop's prices, materials and switches, for the maker only.
import { makerForApi, refuse } from '@/lib/admin';
import { readJson } from '@/lib/api';
import { getSettings, saveSettings } from '@/lib/settings';

export async function GET() {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  return Response.json({ ok: true, settings: await getSettings() }, { headers: { 'cache-control': 'no-store' } });
}

/** Replaces the whole set with what the form sent. Anything missing falls back to the default, as everywhere else. */
export async function PUT(request: Request) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const body = await readJson(request);
  const settings = await saveSettings(body.settings);
  return Response.json({ ok: true, settings }, { headers: { 'cache-control': 'no-store' } });
}
