// What a cart or a draft comes to, priced on the server. The browser works
// out estimates itself as the controls move; this is asked once before the
// order is placed, so the total on screen is the total that will be charged.
import { bad, json, readJson, record } from '@/lib/api';
import { customEstimate, priceCart } from '@/lib/orders';
import { getSettings } from '@/lib/settings';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';

export async function POST(request: Request) {
  const body = await readJson(request);
  const signals = await requestSignals();
  if (!(await rateLimit(limitKey('estimate', signals.ipHash ?? 'unknown'), 120, 600))) return bad('Too many requests. Wait a moment and try again.', 429);
  const settings = await getSettings();
  const custom = record(body.custom);
  if (custom.shape || custom.size) {
    return json({ ok: true, custom: customEstimate(custom, settings), leadDays: settings.leadDays, notice: settings.notice });
  }
  const cart = await priceCart(body.lines, settings);
  if (!cart.ok) return bad(cart.error, 400, cart.field);
  return json({
    ok: true,
    items: cart.items.map((item) => ({ productId: item.productId, name: item.name, slug: item.slug, quantity: item.quantity, unitCents: item.unitCents, lineCents: item.unitCents * item.quantity, summary: item.summary })),
    ...cart.totals,
    leadDays: settings.leadDays,
    notice: settings.notice,
  });
}
