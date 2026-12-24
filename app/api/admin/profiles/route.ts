// Slicing profiles for the maker: list them, add one.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson } from '@/lib/api';
import { cleanProfile, listProfiles, saveProfile } from '@/lib/profiles';

export async function GET() {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  return json({ ok: true, profiles: await listProfiles() });
}

export async function POST(request: Request) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const cleaned = cleanProfile(await readJson(request));
  if (!cleaned.ok) return bad(cleaned.error, 400, cleaned.field);
  return json({ ok: true, profile: await saveProfile(cleaned.value) }, 201);
}
