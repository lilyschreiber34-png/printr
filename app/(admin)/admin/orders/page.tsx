// Every order, by status, with a search by number, name or title.
import type { Metadata } from 'next';
import { OrderRow } from '@/components/admin-order-row';
import { ChipRow } from '@/components/chip-row';
import { Empty, PageWidth } from '@/components/ui';
import { makerTitle, requireMaker } from '@/lib/auth';
import { listOrdersForMakers, type OrderStatus } from '@/lib/orders';

// The title is the page's own for the maker. Anyone else is told the page is not there, and is not told its name.
export async function generateMetadata(): Promise<Metadata> {
  return makerTitle('Orders');
}

const FILTERS: [string, string][] = [
  ['active', 'Active'],
  ['submitted', 'New'],
  ['designing', 'Designing'],
  ['awaiting_approval', 'Awaiting buyer'],
  ['queued', 'Queued'],
  ['printing', 'Printing'],
  ['quality_check', 'Check'],
  ['shipped', 'Shipped'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
  ['all', 'All'],
];

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireMaker('/admin/orders');
  const query = await searchParams;
  const wanted = typeof query.status === 'string' ? query.status : 'active';
  const status = FILTERS.some(([id]) => id === wanted) ? wanted : 'active';
  const search = typeof query.q === 'string' ? query.q.slice(0, 80) : '';
  const orders = await listOrdersForMakers({ status: status === 'all' ? undefined : (status as OrderStatus | 'active'), search: search || undefined });

  return (
    <PageWidth>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Orders</h1>
          <p className="mt-1 text-ink-soft">Requests and shop orders. What needs you first is at the top.</p>
        </div>
        <form action="/admin/orders" method="get" role="search" className="flex w-full max-w-sm items-center gap-2">
          {status !== 'active' && <input type="hidden" name="status" value={status} />}
          <input type="search" name="q" defaultValue={search} placeholder="Number, name or title" aria-label="Search orders" className="field h-11 py-0" />
          <button type="submit" className="inline-flex h-11 shrink-0 cursor-pointer items-center rounded-full bg-carbon px-4 text-sm font-bold text-paper hover:bg-carbon-deep">
            Search
          </button>
        </form>
      </header>

      <ChipRow label="Filter by status">
        {FILTERS.map(([id, label]) => (
          <a key={id} href={`/admin/orders?status=${id}${search ? `&q=${encodeURIComponent(search)}` : ''}`} className="chip shrink-0" aria-current={id === status ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </ChipRow>

      {orders.length === 0 ? (
        <Empty icon="🗂️" title="No orders here">{search ? `Nothing matches “${search}”.` : 'Nothing has this status right now.'}</Empty>
      ) : (
        <ul className="space-y-2">
          {orders.map((order) => (
            <OrderRow key={order.id} order={order} />
          ))}
        </ul>
      )}
    </PageWidth>
  );
}
