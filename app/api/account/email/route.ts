// Whether order updates and messages also arrive by email.
import { bad, bool, json, readJson } from '@/lib/api';
import { getSession, setEmailNotifications } from '@/lib/auth';

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  const body = await readJson(request);
  const enabled = bool(body.notifications);
  await setEmailNotifications(user.id, enabled);
  return json({ ok: true, notifications: enabled });
}
