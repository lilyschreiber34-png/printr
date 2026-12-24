// What Stripe tells this site: that a payment went through, and that money
// went back. Everything here is checked against the signature Stripe signs
// each message with, so nobody can pretend to have paid.

import type Stripe from 'stripe';
import { getDb } from '@/db';
import { env } from '@/env';
import { markPaid, orderById, recordRefund, refundedCents, type Order } from './orders';
import { getStripe, intentOf, stripeEnabled } from './payments';

/** When the buyer comes back from Stripe: finds the order and records the payment if it went through. */
export async function finishCheckout(sessionId: string): Promise<{ order: Order | null; paid: boolean }> {
  if (!stripeEnabled() || !/^[A-Za-z0-9_]+$/.test(sessionId ?? '')) return { order: null, paid: false };
  try {
    const session = await getStripe().checkout.sessions.retrieve(sessionId);
    const orderId = session.metadata?.orderId;
    if (!orderId) return { order: null, paid: false };
    const order = await orderById(orderId);
    if (!order) return { order: null, paid: false };
    const paid = session.payment_status === 'paid';
    // Stripe's message usually arrives first; this covers it being late.
    if (paid && order.paymentStatus === 'unpaid') {
      return { order: await markPaid(orderId, { paymentIntent: intentOf(session), checkoutId: session.id }), paid };
    }
    return { order, paid };
  } catch (error) {
    console.error('[payments] could not read the checkout session', error);
    return { order: null, paid: false };
  }
}

export async function handleStripeWebhook(body: Buffer, signature: string | null): Promise<{ ok: boolean; message: string }> {
  if (!stripeEnabled() || !env.stripe.webhookSecret) return { ok: false, message: 'Stripe webhooks are not set up on this site.' };
  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(body, signature ?? '', env.stripe.webhookSecret);
  } catch (error) {
    return { ok: false, message: `Not a signed Stripe request: ${error instanceof Error ? error.message : 'bad signature'}` };
  }
  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status !== 'paid') return { ok: true, message: 'Not paid yet.' };
      const orderId = session.metadata?.orderId;
      if (!orderId) return { ok: true, message: 'No order on this session.' };
      await markPaid(orderId, { paymentIntent: intentOf(session), checkoutId: session.id });
      return { ok: true, message: `Order ${orderId} paid.` };
    }
    if (event.type === 'charge.refunded') {
      // Money returned from the Stripe dashboard rather than from the order page.
      const charge = event.data.object as Stripe.Charge;
      const intent = typeof charge.payment_intent === 'string' ? charge.payment_intent : null;
      let order: Order | null = null;
      if (intent) {
        const db = await getDb();
        const { rows } = await db.query<{ id: string }>('select id from orders where stripe_payment_intent = $1', [intent]);
        order = rows[0] ? await orderById(String(rows[0].id)) : null;
      }
      // Only the part not already written down is new.
      const difference = order ? (charge.amount_refunded ?? 0) - refundedCents(order) : 0;
      if (order && difference > 0) {
        await recordRefund(order.id, { amountCents: difference, at: new Date().toISOString(), reason: 'Refunded from the Stripe dashboard.', stripeRefundId: null });
        return { ok: true, message: `Order ${order.id}: refund of ${difference} cents recorded.` };
      }
      return { ok: true, message: 'Nothing new to record.' };
    }
    return { ok: true, message: 'Nothing to do for this event.' };
  } catch (error) {
    console.error('[payments] handling a Stripe message failed', error);
    // Stripe sends the message again when this says it failed.
    return { ok: false, message: error instanceof Error ? error.message : 'Handling failed.' };
  }
}
