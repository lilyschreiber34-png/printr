// Everything a buyer has asked for, newest first, with what is waiting on them on top.
import type { Metadata } from 'next';
import Link from 'next/link';
import { Empty, PageWidth } from '@/components/ui';
import { StatusBadge } from '@/components/order-status';
import { requireUser } from '@/lib/auth';
import { unreadForBuyer } from '@/lib/chat';
import { formatDate, money } from '@/lib/client';
import { listOrdersForBuyer, type Order } from '@/lib/orders';

export const metadata: Metadata = { title: 'Your orders' };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser('/orders');
  const query = await searchParams;
  const orders = await listOrdersForBuyer(user.id);
  const unread = await unreadForBuyer(user.id);
  // Orders where something is needed from the buyer come before the rest.
  const needsThem = (order: Order) => order.status !== 'cancelled' && order.status !== 'delivered' && order.paymentStatus === 'unpaid';
  const waiting = orders.filter(needsThem);
  const open = orders.filter((order) => !needsThem(order) && order.status !== 'delivered' && order.status !== 'cancelled');
  const past = orders.filter((order) => order.status === 'delivered' || order.status === 'cancelled');
  const justPaid = query.paid === '1';

  return (
    <PageWidth className="py-8 sm:py-12">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Your orders</h1>
          <p className="mt-1 text-ink-soft">Requests and shop orders, each with its own conversation and tracking.</p>
        </div>
        <Link href="/custom" className="inline-flex h-12 items-center rounded-xl bg-brand px-5 font-bold text-on-brand no-underline hover:bg-brand-hover">
          Ask for something custom
        </Link>
      </header>

      {justPaid && (
        <div className="mb-6 rounded-xl border border-ok/25 bg-ok-soft px-4 py-3 text-sm font-medium text-ink" role="status">
          <span className="font-extrabold">Payment received.</span> The order is in the print queue.
        </div>
      )}

      {orders.length === 0 ? (
        <Empty icon="📦" title="No orders yet" action={<Link href="/shop" className="inline-flex h-12 items-center rounded-xl bg-brand px-5 font-bold text-on-brand no-underline hover:bg-brand-hover">Browse the shop</Link>}>
          Pick something from the shelf, or describe the part you need and it will be modelled for you.{' '}
          <Link href="/custom" className="font-bold text-brand underline">
            Start a custom request
          </Link>
        </Empty>
      ) : (
        <div className="space-y-8">
          {waiting.length > 0 && <Group title="Waiting on you" text="Approve the design or pay to move these forward." orders={waiting} unread={unread} />}
          {open.length > 0 && <Group title="In progress" orders={open} unread={unread} />}
          {past.length > 0 && <Group title="Finished" orders={past} unread={unread} />}
        </div>
      )}
    </PageWidth>
  );
}

function Group({ title, text, orders, unread }: { title: string; text?: string; orders: Order[]; unread: Record<string, number> }) {
  return (
    <section>
      <h2 className="text-xl font-extrabold text-ink">{title}</h2>
      {text && <p className="mt-0.5 text-sm text-muted">{text}</p>}
      <ul className="mt-3 grid gap-3 md:grid-cols-2">
        {orders.map((order) => (
          <li key={order.id}>
            <Row order={order} unread={unread[order.id] ?? 0} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the buyer most needs to know about one order, in one line. */
function nextStep(order: Order): { text: string; urgent: boolean } | null {
  if (order.status === 'cancelled') return null;
  if (order.paymentStatus === 'unpaid' && order.status === 'awaiting_approval' && !order.approvedAt) return { text: 'Look at the design and approve the price', urgent: true };
  if (order.paymentStatus === 'unpaid') return { text: order.kind === 'custom' ? 'Approved. Pay to join the print queue' : 'Not paid yet. Pay to join the print queue', urgent: true };
  return null;
}

function Row({ order, unread }: { order: Order; unread: number }) {
  const step = nextStep(order);
  const count = order.items.reduce((sum, item) => sum + item.quantity, 0) || order.request?.quantity || 1;
  return (
    <Link href={`/orders/${order.id}`} className="card flex items-center gap-4 p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-xl" aria-hidden="true">
        {order.kind === 'custom' ? (order.request?.type === 'part' ? '⬡' : '✦') : order.items[0]?.category === 'part' ? '⬡' : '✦'}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-extrabold text-ink">#{order.number}</span>
          <StatusBadge status={order.status} />
          {(unread > 0 || step?.urgent) && (
            <span className="rounded-full bg-iris-deep px-2 py-0.5 text-[11px] font-extrabold text-white">
              {step?.urgent ? step.text : `${unread} new ${unread === 1 ? 'message' : 'messages'}`}
            </span>
          )}
        </span>
        <span className="mt-0.5 block truncate font-bold text-ink">{order.title}</span>
        <span className="block text-xs text-muted">
          {order.kind === 'custom' ? 'Custom request' : `${count} ${count === 1 ? 'item' : 'items'}`} · {formatDate(order.createdAt)}
          {order.status === 'delivered' && order.deliveredAt ? ` · delivered ${formatDate(order.deliveredAt)}` : ''}
        </span>
      </span>
      <span className="tabular shrink-0 text-base font-extrabold text-ink">{money(order.totalCents)}</span>
    </Link>
  );
}
