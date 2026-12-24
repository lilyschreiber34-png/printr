// The messages of an order's conversation, oldest first. An open conversation
// asks every few seconds for what is newer than what it has (?after=<id>).
import { bad, json } from '@/lib/api';
import { getSession, isMaker } from '@/lib/auth';
import { listMessages, markThreadRead, threadByOrder } from '@/lib/chat';
import { isUuid } from '@/lib/ids';
import { orderFor } from '@/lib/orders';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  const order = await orderFor(user, id);
  if (!order) return bad('That order is not there.', 404);
  // The thread is made when the order is, so this is only a safety net.
  const thread = await threadByOrder(id);
  if (!thread) return json({ messages: [] });
  // Opening the conversation is reading it.
  await markThreadRead(thread.id, isMaker(user) && order.buyerId !== user.id ? 'maker' : 'buyer');
  const query = new URL(request.url).searchParams;
  const cursor = (name: 'before' | 'after') => {
    const value = query.get(name) ?? '';
    return isUuid(value) ? value : undefined;
  };
  return json({ messages: await listMessages(thread.id, { before: cursor('before'), after: cursor('after'), limit: 80 }) });
}
