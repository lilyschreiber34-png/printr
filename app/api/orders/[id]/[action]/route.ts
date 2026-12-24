// Everything a person can do to an order once it exists: the buyer who owns
// it, or a maker. One route, so "who is allowed to do what" is written once.
import { bad, json, list, num, readJson, record, text } from '@/lib/api';
import { isMaker, getSession, type User } from '@/lib/auth';
import { ensureThread, markThreadRead, postMessage } from '@/lib/chat';
import type { DesignInput } from '@/lib/designs';
import { newMessageEmail } from '@/lib/email';
import { fileMeta } from '@/lib/files';
import { cancelJobsForOrder } from '@/lib/jobs';
import { isUuid } from '@/lib/ids';
import { isMaterialId } from '@/lib/materials';
import { notify, notifyMakers } from '@/lib/notify';
import {
  approveDesign,
  cancelOrder,
  markDelivered,
  markPaid,
  markShipped,
  orderFor,
  refundOrder,
  setNote,
  setQuote,
  setShipTo,
  setStatus,
  startDesigning,
  type Order,
  type OrderResult,
} from '@/lib/orders';
import { createCheckout, demoPayments } from '@/lib/payments';
import { limitKey, rateLimit } from '@/lib/signals';

type Context = { params: Promise<{ id: string; action: string }> };

/** What the browser needs after a change: enough to update the page without asking again. */
const brief = (order: Order) => ({ id: order.id, status: order.status, paymentStatus: order.paymentStatus, totalCents: order.totalCents, approvedAt: order.approvedAt });

const settled = (result: OrderResult) => (result.ok ? json({ ok: true, order: brief(result.order) }) : bad(result.error, 400, result.field));
const forbidden = () => bad('You are not allowed to do that on this order.', 403);
/** A maker who has not finished setting up the second factor yet. */
const notSecured = () => bad('Set up two-factor login first, on the security page.', 403);

export async function POST(request: Request, context: Context) {
  const { id, action } = await context.params;
  const session = await getSession();
  const user: User | null = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  const order = await orderFor(user, id);
  if (!order) return bad('That order is not there.', 404);
  // Running the shop from here (quoting, shipping, refunding) needs the second factor. Talking and cancelling do not.
  const maker = isMaker(user) && (user.twoFactor || action === 'message' || action === 'read' || action === 'cancel');
  const own = order.buyerId === user.id;
  const body = action === 'received' || action === 'read' ? {} : await readJson(request);

  switch (action) {
    // --- The buyer -----------------------------------------------------------
    case 'cancel': {
      if (!own && !maker) return forbidden();
      const cancelled = await cancelOrder(id, { byUserId: user.id, byMaker: maker, reason: body.reason });
      // A cancelled order is never printed: whatever was in the queue for it goes too.
      if (cancelled.ok) await cancelJobsForOrder(id, user.id);
      return settled(cancelled);
    }
    case 'approve': {
      if (!own) return forbidden();
      return settled(await approveDesign(id, text(body.designId, 40) || null, user.id));
    }
    case 'pay': {
      if (!own) return forbidden();
      if (!(await rateLimit(limitKey('pay', user.id, id), 12, 600))) return bad('Too many attempts. Wait a few minutes.', 429);
      if (order.paymentStatus !== 'unpaid') return bad('This order is already paid for.');
      if (order.kind === 'custom' && !order.approvedAt && order.status !== 'cancelled') return bad('Approve the design and the price first.', 400, 'approve');
      if (demoPayments()) {
        await markPaid(id, { demo: true });
        return json({ ok: true, paid: true, demo: true });
      }
      const checkout = await createCheckout(order);
      return checkout.ok ? json({ ok: true, url: checkout.url }) : bad(checkout.error);
    }
    case 'received': {
      if (!own && !maker) return forbidden();
      return settled(await markDelivered(id, user.id));
    }
    case 'note': {
      if (!own) return forbidden();
      return settled(await setNote(id, body.note, user.id));
    }
    case 'address': {
      if (!own) return forbidden();
      return settled(await setShipTo(id, body.shipTo, user.id));
    }
    // --- The chat ---------------------------------------------------------------
    case 'message': {
      if (!(await rateLimit(limitKey('chat', user.id), 30, 600))) return bad('You are sending messages very fast. Wait a moment.', 429);
      // A buyer may only attach what they uploaded; a maker may attach anything of theirs or the shop's.
      const allowed: unknown[] = [];
      for (const fileId of list(body.fileIds).slice(0, 8)) {
        if (typeof fileId !== 'string' || !isUuid(fileId)) continue;
        const meta = await fileMeta(fileId);
        if (meta && (maker || meta.uploaderId === user.id || meta.ownerId === user.id)) allowed.push(fileId);
      }
      const thread = await ensureThread(id, order.buyerId);
      const posted = await postMessage(thread, { senderId: user.id, fromBuyer: own, body: body.body, fileIds: allowed });
      if (!posted.ok) return bad(posted.error);
      const preview = posted.message.body.slice(0, 120) || (posted.message.files[0] ? `Sent ${posted.message.files[0].name}` : '');
      if (own) {
        await notifyMakers(
          { kind: 'message', title: `${order.buyerName}: order #${order.number}`, body: preview, link: `/admin/orders/${id}`, email: newMessageEmail('', order.number, 'buyer', preview) },
          { exceptUserId: user.id },
        );
      } else {
        await notify(order.buyerId, { kind: 'message', title: `New message on order #${order.number}`, body: preview, link: `/orders/${id}`, email: newMessageEmail(order.buyerName, order.number, 'maker', preview) });
      }
      return json({ ok: true, message: posted.message });
    }
    case 'read': {
      const thread = await ensureThread(id, order.buyerId);
      await markThreadRead(thread, maker && !own ? 'maker' : 'buyer');
      return json({ ok: true });
    }
    // --- The maker ---------------------------------------------------------------
    case 'status': {
      if (!maker) return isMaker(user) ? notSecured() : forbidden();
      return settled(await setStatus(id, body.status, user.id, body.reason));
    }
    case 'start': {
      if (!maker) return isMaker(user) ? notSecured() : forbidden();
      return settled(await startDesigning(id, user.id));
    }
    case 'quote': {
      if (!maker) return isMaker(user) ? notSecured() : forbidden();
      // A price can come with a new version of the model, or on its own, and with a different material or colour.
      const design = record(body.design);
      const withDesign = text(design.shape, 40) || list(design.uploads).length > 0 ? { ...(design as unknown as DesignInput) } : null;
      return settled(
        await setQuote(
          id,
          { itemsCents: num(body.itemsCents), note: body.note, design: withDesign, material: isMaterialId(body.material) ? body.material : undefined, color: typeof body.color === 'string' ? body.color : undefined },
          user.id,
        ),
      );
    }
    case 'ship': {
      if (!maker) return isMaker(user) ? notSecured() : forbidden();
      return settled(await markShipped(id, { carrier: body.carrier, number: body.number, url: body.url }, user.id));
    }
    case 'refund': {
      if (!maker) return isMaker(user) ? notSecured() : forbidden();
      return settled(await refundOrder(id, { amountCents: num(body.amountCents), reason: text(body.reason, 500) || 'Refunded by the maker.' }, user.id));
    }
    default:
      return bad('Unknown action.', 404);
  }
}
