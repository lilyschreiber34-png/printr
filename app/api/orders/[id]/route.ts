// Where an order has got to, as the browser needs to know it between full page
// loads: the order page asks this every few seconds and redraws when it changes.
import { json } from '@/lib/api';
import { getSession } from '@/lib/auth';
import { currentPrice, orderFor } from '@/lib/orders';

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return json({ ok: false }, 401);
  const order = await orderFor(user, id);
  if (!order) return json({ ok: false }, 404);
  const price = currentPrice(order);
  return json({
    ok: true,
    order: {
      id: order.id,
      number: order.number,
      status: order.status,
      paymentStatus: order.paymentStatus,
      totalCents: price.totalCents,
      isEstimate: price.isEstimate,
      approvedAt: order.approvedAt,
      updatedAt: order.updatedAt,
    },
  });
}
