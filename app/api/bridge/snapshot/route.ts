// A picture from a printer's camera, sent as the bytes of the picture itself.
// Only the newest is kept for each printer; the dashboard asks for it at
// /api/admin/printers/<id>/camera and never lets a browser hold on to it.
import { type NextRequest } from 'next/server';
import { json, text } from '@/lib/api';
import { bridgeAuth, serves } from '@/lib/bridge';
import { checkFile, saveFile } from '@/lib/files';
import { printerById, setSnapshot } from '@/lib/printers';
import { limitKey, rateLimit } from '@/lib/signals';

const MOST = 5 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const bridge = await bridgeAuth(request);
  if (!bridge) return json({ error: 'This bridge token is not accepted.' }, 401);
  const id = text(request.nextUrl.searchParams.get('printer'), 40);
  const printer = id ? await printerById(id) : null;
  if (!printer || !serves(printer, bridge)) return json({ error: 'Unknown printer.' }, 404);
  if (Number(request.headers.get('content-length')) > MOST) return json({ error: 'That picture is too large.' }, 413);
  if (!(await rateLimit(limitKey('bridge-snapshot', bridge.id), 600, 60))) return json({ error: 'Too many pictures. Wait a moment.' }, 429);

  const bytes = new Uint8Array(await request.arrayBuffer());
  // Judged by its first bytes, never by what the bridge says it is.
  const check = checkFile('snapshot', 'camera.jpg', bytes);
  if (!check.ok) return json({ error: check.error }, 400);
  const file = await saveFile({ kind: 'snapshot', name: `camera-${printer.id}.jpg`, bytes });
  await setSnapshot(printer.id, file.id);
  return json({ ok: true, at: new Date().toISOString() });
}
