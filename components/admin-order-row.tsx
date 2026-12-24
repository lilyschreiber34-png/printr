// One order as a line in the maker's lists: what it is, whose it is, where it is.
import Link from 'next/link';
import { StatusBadge } from '@/components/order-status';
import { formatDate, money } from '@/lib/client';
import type { MakerOrder } from '@/lib/orders';

export function OrderRow({ order }: { order: MakerOrder }) {
  return (
    <Link href={`/admin/orders/${order.id}`} className="card block p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-sm font-extrabold text-muted">#{order.number}</span>
        <span className="truncate text-sm font-extrabold text-ink">{order.title}</span>
        <span className="ml-auto flex items-center gap-2">
          {order.unread > 0 && <span className="rounded-full bg-iris-deep px-2 py-0.5 text-[11px] font-extrabold text-white">{order.unread} new</span>}
          <StatusBadge status={order.status} />
        </span>
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>{order.buyerName}</span>
        <span>{order.kind === 'custom' ? 'Custom request' : 'Shop order'}</span>
        <span>{order.paymentStatus === 'unpaid' ? 'not paid' : order.paymentStatus === 'refunded' ? 'refunded' : order.paymentStatus === 'partially_refunded' ? 'partly refunded' : 'paid'}</span>
        <span className="tabular font-bold text-ink">{money(order.totalCents)}</span>
        <span>{formatDate(order.createdAt)}</span>
      </span>
    </Link>
  );
}
