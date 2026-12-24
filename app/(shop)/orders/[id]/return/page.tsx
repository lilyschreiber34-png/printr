// Where Stripe sends the buyer back to after paying. Records the payment if
// Stripe's own message has not arrived yet, then opens the order.
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { orderFor } from '@/lib/orders';
import { finishCheckout } from '@/lib/webhooks';

export const metadata: Metadata = { title: 'Payment', robots: { index: false } };

export default async function ReturnPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const id = (await params).id;
  // Not theirs (or not an order): the same page as a link that leads nowhere.
  if (!(await orderFor(user, id))) redirect('/orders');
  const query = await searchParams;
  const session = typeof query.session_id === 'string' ? query.session_id : '';
  const result = session ? await finishCheckout(session) : { order: null, paid: false };
  // Stripe's message usually lands first; either way the order is paid by now.
  // The good news is only shown when the payment was for this very order.
  const paid = result.paid && result.order?.id === id;
  redirect(`/orders/${id}${paid ? '?paid=1' : ''}`);
}
