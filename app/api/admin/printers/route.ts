// The maker's printers: list them, add one.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson } from '@/lib/api';
import { addPrinter, cleanPrinter, listBridgeTokens, listPrinters } from '@/lib/printers';

export async function GET() {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const [printers, bridges] = await Promise.all([listPrinters(), listBridgeTokens()]);
  return json({ ok: true, printers, bridges });
}

export async function POST(request: Request) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const body = await readJson(request);
  const printer = cleanPrinter(body);
  if (!printer.ok) return bad(printer.error, 400, printer.field);
  const bridges = await listBridgeTokens();
  const bridgeId = typeof body.bridgeId === 'string' && body.bridgeId ? body.bridgeId : null;
  if (bridgeId && !bridges.some((b) => b.id === bridgeId && !b.revokedAt)) return bad('That bridge connection is not there.', 400, 'bridgeId');
  const made = await addPrinter(printer.value, bridgeId);
  return json({ ok: true, printer: made }, 201);
}
