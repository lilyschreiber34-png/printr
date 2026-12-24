// One bridge connection: take its token away. A bridge using it is refused from its next call on.
import { makerForApi, refuse } from '@/lib/admin';
import { json } from '@/lib/api';
import { listBridgeTokens, revokeBridgeToken } from '@/lib/printers';

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  if (!(await listBridgeTokens()).some((b) => b.id === id)) return json({ ok: true });
  await revokeBridgeToken(id);
  return json({ ok: true, bridges: await listBridgeTokens() });
}
