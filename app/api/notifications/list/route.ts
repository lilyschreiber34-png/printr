// The latest notices, for the list under the bell.
import { getSession } from '@/lib/auth';
import { json } from '@/lib/api';
import { listNotifications } from '@/lib/notify';

export async function GET() {
  const session = await getSession();
  if (!session || session.mfaPending) return json([]);
  return json(await listNotifications(session.user.id, 12));
}
