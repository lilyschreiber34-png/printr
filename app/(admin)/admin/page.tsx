// The maker's front page: what needs them now, what is in the workshop, and who is waiting on an answer.
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, MessageSquare, Printer } from 'lucide-react';
import { OrderRow } from '@/components/admin-order-row';
import { StatusBadge } from '@/components/order-status';
import { PageWidth } from '@/components/ui';
import { adminOverview } from '@/lib/admin';
import { makerTitle, requireMaker } from '@/lib/auth';
import { makerInbox } from '@/lib/chat';
import { timeAgo } from '@/lib/client';
import { listOrdersForMakers } from '@/lib/orders';
import { printingSummary } from '@/lib/print-dashboard';

// The title is the page's own for the maker. Anyone else is told the page is not there, and is not told its name.
export async function generateMetadata(): Promise<Metadata> {
  return makerTitle('Overview');
}

export default async function AdminOverviewPage() {
  const maker = await requireMaker('/admin');
  const [overview, next, inbox, printing] = await Promise.all([adminOverview(), listOrdersForMakers({ status: 'active' }), makerInbox(), printingSummary()]);
  const waiting = next.filter((order) => order.status === 'submitted' || order.status === 'designing');
  const rest = next.filter((order) => order.status !== 'submitted' && order.status !== 'designing').slice(0, 6);
  const tiles: { label: string; value: number; href: string; hint: string }[] = [
    { label: 'To work on', value: overview.toWorkOn, href: '/admin/orders?status=active', hint: 'new requests and designs to make' },
    { label: 'Waiting on the buyer', value: overview.counts.awaiting_approval, href: '/admin/orders?status=awaiting_approval', hint: 'design and price sent' },
    { label: 'In the workshop', value: overview.inTheWorkshop, href: '/admin/orders?status=queued', hint: 'queued, printing, being checked' },
    { label: 'Ready or on the way', value: overview.counts.quality_check + overview.counts.shipped, href: '/admin/orders?status=shipped', hint: 'to pack, or sent' },
  ];
  const printingWords = [
    printing.busy ? `${printing.busy} printer${printing.busy === 1 ? '' : 's'} printing` : '',
    printing.toApprove ? `${printing.toApprove} job${printing.toApprove === 1 ? '' : 's'} to approve` : '',
    printing.alerts ? `${printing.alerts} alert${printing.alerts === 1 ? '' : 's'}` : '',
  ].filter(Boolean);

  return (
    <PageWidth>
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Good to see you, {maker.name.split(' ')[0]}</h1>
        <p className="mt-1 text-ink-soft">
          {overview.toWorkOn === 0 ? 'Nothing new to start.' : `${overview.toWorkOn} ${overview.toWorkOn === 1 ? 'order is' : 'orders are'} waiting to be started.`}
          {overview.unreadMessages > 0 ? ` ${overview.unreadMessages} ${overview.unreadMessages === 1 ? 'conversation has' : 'conversations have'} a message not read yet.` : ''}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Link key={tile.label} href={tile.href} className="card block p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">{tile.label}</p>
            <p className="tabular mt-1 text-3xl font-extrabold leading-none text-ink">{tile.value}</p>
            <p className="mt-1.5 text-xs text-muted">{tile.hint}</p>
          </Link>
        ))}
      </div>

      {/* The workshop in one line. It leads to the print dashboard, where prints are approved and started. */}
      <Link href="/admin/prints" className={`card mt-3 flex flex-wrap items-center gap-3 p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop ${printing.alerts ? 'border-l-4 border-l-danger' : ''}`}>
        <Printer className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
        <span className="text-sm font-extrabold text-ink">Printing</span>
        <span className="min-w-0 flex-1 text-sm text-ink-soft">
          {printing.printers === 0
            ? 'No printers yet. Add one, then run the bridge program next to it.'
            : printingWords.length
              ? printingWords.join(' · ')
              : `${printing.online} of ${printing.printers} printer${printing.printers === 1 ? '' : 's'} answering. Nothing to approve, nothing printing.`}
        </span>
        <ArrowRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      </Link>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start">
        <section>
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-xl font-extrabold text-ink">Next up</h2>
            <Link href="/admin/orders" className="tap inline-flex items-center gap-1 text-sm font-bold text-brand no-underline hover:underline">
              All orders <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          {next.length === 0 ? (
            <div className="card p-8 text-center text-sm text-muted">No active orders. When a request or an order comes in, it shows up here.</div>
          ) : (
            <ul className="space-y-2">
              {waiting.map((order) => (
                <OrderRow key={order.id} order={order} />
              ))}
              {rest.map((order) => (
                <OrderRow key={order.id} order={order} />
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-xl font-extrabold text-ink">Waiting on a reply</h2>
          {inbox.length === 0 ? (
            <div className="card p-8 text-center text-sm text-muted">Every conversation is up to date.</div>
          ) : (
            <ul className="space-y-2">
              {inbox.slice(0, 6).map((thread) => (
                <li key={thread.id}>
                  <Link href={`/admin/orders/${thread.orderId}`} className="card block p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
                    <span className="flex flex-wrap items-center gap-2">
                      <MessageSquare className="h-4 w-4 text-brand" aria-hidden="true" />
                      <span className="text-sm font-extrabold text-ink">
                        #{thread.orderNumber} · {thread.buyerName}
                      </span>
                      <StatusBadge status={thread.orderStatus} dot={false} />
                    </span>
                    <span className="mt-1 line-clamp-2 block text-sm text-ink-soft">{thread.preview}</span>
                    <span className="mt-1 block text-xs text-muted">{timeAgo(thread.lastMessageAt)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PageWidth>
  );
}
