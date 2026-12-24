// Taking money. Card payments go through Stripe Checkout, which hosts the
// card form itself, so no card number ever reaches this site. While a site
// is being built without Stripe, a payment can be recorded by hand instead
// (see /api/orders/[id]/pay), so the whole order can be tried end to end.
// Only this file and lib/webhooks.ts talk to Stripe.

import Stripe from 'stripe';
import { getDb } from '@/db';
import { env } from '@/env';
import { currentPrice, type Order } from './orders';

/** True when cards can be taken on this site. */
export function stripeEnabled(): boolean {
  return !!env.stripe.secretKey;
}

/** True when "Pay" works without Stripe. Never on a live site. */
export function demoPayments(): boolean {
  return !env.isProd && !stripeEnabled();
}

let client: Stripe | null = null;

/** The Stripe client, made the first time it is needed, so nothing touches Stripe without a key. */
export function getStripe(): Stripe {
  client ??= new Stripe(env.stripe.secretKey ?? '', { maxNetworkRetries: 2 });
  return client;
}

/** The payment intent of a Checkout session, whichever of Stripe's two shapes it came in. */
export function intentOf(session: Stripe.Checkout.Session): string | null {
  return typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
}

export type CheckoutResult = { ok: true; url: string; sessionId: string } | { ok: false; error: string };

/** An hour from now, or earlier when the price stops being good before that. */
function sessionExpiry(validUntil: string | null): number {
  const latest = Math.floor(Date.now() / 1000) + 23 * 3600;
  const until = validUntil ? Math.floor(Date.parse(validUntil) / 1000) : latest;
  // Stripe needs at least 30 minutes; past that, the sooner of the two.
  return Math.max(Math.floor(Date.now() / 1000) + 31 * 60, Math.min(latest, until));
}

/**
 * A Stripe Checkout page for the order, with the amount taken from the order
 * as the server recorded it. The browser sends nothing but the order id.
 */
export async function createCheckout(order: Order): Promise<CheckoutResult> {
  if (!stripeEnabled()) return { ok: false, error: 'Card payments are not set up on this site yet.' };
  if (order.paymentStatus !== 'unpaid') return { ok: false, error: 'This order is already paid for.' };
  if (order.status === 'cancelled') return { ok: false, error: 'This order was cancelled.' };
  const price = currentPrice(order);
  try {
    const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
      order.kind === 'product'
        ? order.items.map((item) => ({
            quantity: item.quantity,
            price_data: { currency: 'usd', unit_amount: item.unitCents, product_data: { name: item.name, description: item.summary } },
          }))
        : [
            {
              quantity: 1,
              price_data: { currency: 'usd', unit_amount: price.itemsCents, product_data: { name: order.title, description: `Custom print, made to order (${order.request?.quantity ?? 1} ×)` } },
            },
          ];
    const session = await getStripe().checkout.sessions.create({
      mode: 'payment',
      customer_email: order.email,
      client_reference_id: order.id,
      metadata: { orderId: order.id, buyerId: order.buyerId },
      payment_intent_data: { metadata: { orderId: order.id } },
      line_items: lineItems,
      // One flat rate, already shown to the buyer on the checkout page of this site.
      shipping_options: [
        { shipping_rate_data: { type: 'fixed_amount', display_name: price.shippingCents ? 'Shipping' : 'Free shipping', fixed_amount: { amount: price.shippingCents, currency: 'usd' } } },
      ],
      success_url: `${env.appUrl}/orders/${order.id}/return?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.appUrl}/orders/${order.id}`,
      // The page stops working when the price would no longer be honoured.
      expires_at: sessionExpiry(price.validUntil),
    });
    if (!session.url) return { ok: false, error: 'Stripe did not give a payment page. Try again.' };
    // An older page that was never used is simply left behind.
    const db = await getDb();
    await db.query('update orders set stripe_checkout_id = $2, updated_at = now() where id = $1', [order.id, session.id]);
    return { ok: true, url: session.url, sessionId: session.id };
  } catch (error) {
    console.error('[payments] checkout failed', error);
    return { ok: false, error: error instanceof Error ? error.message : 'The payment page could not be opened. Try again.' };
  }
}

export type RefundResult = { ok: true; stripeRefundId: string | null } | { ok: false; error: string };

/** Sends money back to the card it came from. A payment recorded by hand has nowhere to go. */
export async function refundPayment(order: Pick<Order, 'stripePaymentIntent' | 'stripeCheckoutId'>, amountCents: number): Promise<RefundResult> {
  if (!order.stripePaymentIntent && !order.stripeCheckoutId) return { ok: true, stripeRefundId: null };
  if (!stripeEnabled()) return { ok: false, error: 'Card payments are not set up on this site, so the money cannot be returned from here. Refund it in the Stripe dashboard.' };
  try {
    let intent = order.stripePaymentIntent;
    if (!intent && order.stripeCheckoutId) intent = intentOf(await getStripe().checkout.sessions.retrieve(order.stripeCheckoutId));
    if (!intent) return { ok: false, error: 'Stripe has no card payment for this order to return money from.' };
    const refund = await getStripe().refunds.create({ payment_intent: intent, amount: amountCents });
    return { ok: true, stripeRefundId: refund.id };
  } catch (error) {
    console.error('[payments] refund failed', error);
    return { ok: false, error: error instanceof Error ? error.message : 'Stripe could not return the money. Try again, or refund it in the Stripe dashboard.' };
  }
}
