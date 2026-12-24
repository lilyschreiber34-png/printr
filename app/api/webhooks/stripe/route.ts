// Stripe calls this when money moves: a payment goes through, or comes back.
// The body is read raw, because the signature is computed over the exact bytes.
import { json } from '@/lib/api';
import { handleStripeWebhook } from '@/lib/webhooks';

export async function POST(request: Request) {
  const body = Buffer.from(await request.arrayBuffer());
  const result = await handleStripeWebhook(body, request.headers.get('stripe-signature'));
  // A failure makes Stripe send the message again, which is what should happen.
  return json({ ok: result.ok, message: result.message }, result.ok ? 200 : 400);
}
