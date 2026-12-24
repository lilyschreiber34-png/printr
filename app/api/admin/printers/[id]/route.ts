// One printer: change what it is called and what it can do, or take it away.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson } from '@/lib/api';
import { cleanPrinter, listBridgeTokens, printerById, removePrinter, updatePrinter } from '@/lib/printers';

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const printer = await printerById(id);
  if (!printer) return bad('That printer is not there.', 404);
  const body = await readJson(request);
  const cleaned = cleanPrinter(body, printer);
  if (!cleaned.ok) return bad(cleaned.error, 400, cleaned.field);
  const bridges = await listBridgeTokens();
  const bridgeId = typeof body.bridgeId === 'string' ? (body.bridgeId || null) : printer.bridgeId;
  if (bridgeId && !bridges.some((b) => b.id === bridgeId && !b.revokedAt)) return bad('That bridge connection is not there.', 400, 'bridgeId');
  return json({ ok: true, printer: await updatePrinter(id, cleaned.value, bridgeId) });
}

export async function DELETE(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const gone = await removePrinter(id);
  return gone.ok ? json({ ok: true }) : bad(gone.error, 409);
}
