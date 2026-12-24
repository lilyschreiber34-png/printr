// One slicing profile: change it, or take it away. A job that was approved keeps
// its own copy of the settings, so an edit never changes a print already in the queue.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson } from '@/lib/api';
import { getDb } from '@/db';
import { isUuid } from '@/lib/ids';
import { cleanProfile, deleteProfile, listProfiles, profileById, saveProfile } from '@/lib/profiles';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const before = isUuid(id) ? await profileById(id) : null;
  if (!before) return bad('That profile is not there.', 404);
  const cleaned = cleanProfile(await readJson(request), before);
  if (!cleaned.ok) return bad(cleaned.error, 400, cleaned.field);
  return json({ ok: true, profile: await saveProfile(cleaned.value, id) });
}

export async function DELETE(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  if (!isUuid(id) || !(await profileById(id))) return bad('That profile is not there.', 404);
  // The shop is never left without a profile to slice with.
  if ((await listProfiles()).length <= 1) return bad('This is the only slicing profile left, so it cannot be removed.', 409);
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from jobs where profile_id = $1 and status in ('pending', 'approved')`, [id]);
  if ((rows[0]?.n ?? 0) > 0) return bad('A job waiting in the queue uses this profile. Choose another for it first.', 409);
  await deleteProfile(id);
  return json({ ok: true, profiles: await listProfiles() });
}
