// Bridge connections: one token for each computer that runs the bridge program.
// The token is shown once, when it is made; from then on only its hash is kept.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson, text } from '@/lib/api';
import { createBridgeToken, listBridgeTokens } from '@/lib/printers';

export async function GET() {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  return json({ ok: true, bridges: await listBridgeTokens() });
}

export async function POST(request: Request) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const name = text((await readJson(request)).name, 60).trim();
  if (!name) return bad('Give this connection a name, such as the computer it runs on.', 400, 'name');
  if ((await listBridgeTokens()).filter((b) => !b.revokedAt).length >= 12) return bad('There are already twelve bridge connections. Revoke one you no longer use first.', 400);
  const made = await createBridgeToken(name);
  return json({ ok: true, bridge: made.token, secret: made.secret }, 201);
}
