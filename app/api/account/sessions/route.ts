// The devices signed in to an account. GET lists them, POST with an id signs
// that one out, POST with "everywhere" signs out all the others.
import { bad, json, readJson, text } from '@/lib/api';
import { currentSessionTokenHash, destroyAllSessions, destroyDevice, describeDevice, getSession, listDevices } from '@/lib/auth';

export async function GET() {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  const devices = await listDevices(user.id);
  return json({
    ok: true,
    devices: devices.map((device) => ({ id: device.id, name: describeDevice(device.userAgent), createdAt: device.createdAt, lastSeenAt: device.lastSeenAt, current: device.current })),
  });
}

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  const body = await readJson(request);
  if (body.everywhere === true) {
    await destroyAllSessions(user.id, (await currentSessionTokenHash()) ?? undefined);
    return json({ ok: true });
  }
  const id = text(body.id, 32);
  const devices = await listDevices(user.id);
  const device = devices.find((d) => d.id === id);
  if (!device) return bad('That device is not signed in any more.', 404);
  await destroyDevice(user.id, id);
  // Signing out the device being used ends this session too.
  return json({ ok: true, signedOut: device.current });
}
