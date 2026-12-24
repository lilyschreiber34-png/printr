// Starts an order: things from the cart, or a custom request.
import { bad, json, readJson } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { createCustomOrder, createProductOrder, type Order } from '@/lib/orders';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in to place an order.', 401);
  const body = await readJson(request);
  const signals = await requestSignals();
  if (!(await rateLimit(limitKey('order', user.id, signals.ipHash), 12, 3600))) return bad('Too many orders in a short time. Wait a bit and try again.', 429);

  const result = body.kind === 'custom' ? await createCustomOrder(user, body) : await createProductOrder(user, body);
  const brief = (order: Order) => ({ id: order.id, number: order.number, kind: order.kind, title: order.title, status: order.status, totalCents: order.totalCents, link: `/orders/${order.id}` });
  return result.ok ? json({ ok: true, order: brief(result.order) }) : bad(result.error, 400, result.field);
}
