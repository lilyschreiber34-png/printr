// One printer alert: the maker has seen it and dealt with it.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json } from '@/lib/api';
import { isUuid } from '@/lib/ids';
import { resolveAlerts } from '@/lib/printers';

type Context = { params: Promise<{ id: string }> };

export async function POST(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  if (!isUuid(id)) return bad('That alert is not there.', 404);
  await resolveAlerts({ ids: [id] });
  return json({ ok: true });
}
