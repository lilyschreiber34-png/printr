// Marks one notice, or all of them, as read.
import { getSession } from '@/lib/auth';
import { bad, json, readJson, text } from '@/lib/api';
import { markAllRead, markRead } from '@/lib/notify';

export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.mfaPending) return bad('Sign in first.', 401);
  const body = await readJson(request);
  if (body.all === true) await markAllRead(session.user.id);
  else {
    const id = text(body.id, 40);
    if (id) await markRead(session.user.id, id);
  }
  return json({ ok: true });
}
