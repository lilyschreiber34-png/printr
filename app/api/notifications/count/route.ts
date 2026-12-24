// How many unread notices the bell should show.
import { getSession } from '@/lib/auth';
import { json } from '@/lib/api';
import { unreadCount } from '@/lib/notify';

export async function GET() {
  const session = await getSession();
  if (!session || session.mfaPending) return json({ count: 0 });
  return json({ count: await unreadCount(session.user.id) });
}
