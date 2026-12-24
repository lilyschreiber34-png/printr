// How a command went on the printer: it was done, or it was not and why.
// The job changes here, in the app, once the bridge has answered for it.
import { type NextRequest } from 'next/server';
import { json, readJson, text } from '@/lib/api';
import { bridgeAuth } from '@/lib/bridge';
import { commandResult } from '@/lib/jobs';
import { isUuid } from '@/lib/ids';

export async function POST(request: NextRequest) {
  const bridge = await bridgeAuth(request);
  if (!bridge) return json({ error: 'This bridge token is not accepted.' }, 401);
  const body = await readJson(request);
  const id = text(body.id, 60);
  if (!isUuid(id)) return json({ error: 'No such command.' }, 404);
  await commandResult(id, body.ok === true, text(body.error, 500) || null);
  return json({ ok: true });
}
