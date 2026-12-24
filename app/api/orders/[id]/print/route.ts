// How the printing of an order is going, for whoever the order belongs to: each
// job's progress, and the pictures kept for its timelapse. The pictures
// themselves are served by /api/files, which lets only their owner and the
// maker see them.
import { json } from '@/lib/api';
import { getSession, isMaker } from '@/lib/auth';
import { orderFor } from '@/lib/orders';
import { orderProgress } from '@/lib/print-progress';

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const { id } = await context.params;
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  // Not allowed reads exactly like not there.
  const order = user ? await orderFor(user, id) : null;
  if (!order) return json({ error: 'Not found' }, 404);
  return json({ ok: true, ...(await orderProgress(order)), viewer: isMaker(user) ? 'maker' : 'buyer' });
}
