// The maker's panic button: the printer stops everything, whatever is on it.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json } from '@/lib/api';
import { emergencyStop } from '@/lib/jobs';

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const result = await emergencyStop(id, access.user.id);
  return result.ok ? json({ ok: true }) : bad(result.error, 400);
}
