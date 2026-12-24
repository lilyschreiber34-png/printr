// One order, as the maker works on it: what was asked for, with the photos and
// measurements; the design to finish and the price to send; the status
// controls; and the conversation with the buyer.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Flag } from 'lucide-react';
import { QuoteArea, StartButton, StatusPanel, Work } from '@/components/admin-order';
import { ModelViewer } from '@/components/model-viewer';
import { OrderChat } from '@/components/order-chat';
import { OrderPrinting } from '@/components/order-printing';
import { StatusBadge, StatusSteps } from '@/components/order-status';
import { Money, PageWidth } from '@/components/ui';
import { requireMaker } from '@/lib/auth';
import { listMessages } from '@/lib/chat';
import { formatDate, money, timeAgo } from '@/lib/client';
import { getTemplate } from '@/lib/cad/parts';
import { listDesigns, type Design } from '@/lib/designs';
import { fileUrl } from '@/lib/files';
import { jobsForOrder } from '@/lib/jobs';
import { MATERIALS, colorById } from '@/lib/materials';
import { HEAT_OPTIONS, LOAD_OPTIONS, PHOTO_ANGLES, currentPrice, listEvents, orderFor, refundedCents, type Order } from '@/lib/orders';
import { listPrinters } from '@/lib/printers';
import { listProfiles } from '@/lib/profiles';
import { carrierById } from '@/lib/shipping';
import { getSettings, offeredMaterials } from '@/lib/settings';

type Context = { params: Promise<{ id: string }> };

/** Why an order cannot be put in the print queue, when it cannot. */
function notQueueable(order: Order): string | null {
  if (order.paymentStatus === 'unpaid') return 'Nothing is printed until the order is paid for.';
  if (order.paymentStatus !== 'paid') return 'This order was refunded, so nothing more is printed for it.';
  if (order.status === 'cancelled') return 'Nothing more is printed for a cancelled order.';
  if (order.status === 'shipped' || order.status === 'delivered') return 'This order has left the workshop.';
  return null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const maker = await requireMaker();
  const order = await orderFor(maker, (await params).id);
  return { title: order ? `Order #${order.number}` : 'Order' };
}

export default async function AdminOrderPage({ params }: Context) {
  const maker = await requireMaker('/admin/orders');
  const order = await orderFor(maker, (await params).id);
  if (!order) notFound();
  const [events, designs, messages, settings, jobs, printers, profiles] = await Promise.all([
    listEvents(order.id, 'maker'),
    listDesigns(order.id),
    listMessages(order.id, { limit: 80 }),
    getSettings(),
    jobsForOrder(order.id),
    listPrinters(),
    listProfiles(),
  ]);
  const rates = { pricing: settings.pricing, pricePerGram: Object.fromEntries(settings.materials.map((m) => [m.id, m.pricePerGramCents])) };
  const materials = offeredMaterials(settings).map((m) => m.id);
  const price = currentPrice(order);
  const request = order.request;
  const quoted = designs.find((d) => d.id === (order.breakdown.final?.designId ?? order.approvedDesignId)) ?? designs.at(-1) ?? null;
  const suggested = order.breakdown.estimate?.itemsCents ?? order.subtotalCents;
  const unpaid = order.paymentStatus === 'unpaid';
  const quoteable = order.kind === 'custom' && unpaid && !!request;
  // The editor opens on the design the price was last given for, when that is a shape, so a
  // second quote carries on from it instead of from the buyer's first draft.
  const opening = quoted?.shape ? quoted : null;
  const requestView = request && {
    type: request.type,
    shape: opening?.shape ?? request.shape,
    params: opening?.params ?? request.params,
    scale: request.scale,
    material: request.material,
    color: request.color,
    quantity: request.quantity,
  };

  return (
    <PageWidth>
      <nav aria-label="Breadcrumb" className="-mt-2 text-sm text-muted">
        <Link href="/admin/orders" className="tap font-bold text-ink-soft no-underline hover:text-brand">
          Orders
        </Link>
        <span aria-hidden="true"> / </span>
        <span className="tap font-bold text-ink">#{order.number}</span>
      </nav>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-extrabold uppercase tracking-wider text-brand">
            {order.kind === 'custom' ? 'Custom request' : 'Shop order'} · {order.buyerName}
          </p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{order.title}</h1>
          <p className="mt-1.5 text-sm text-muted">
            <a href={`mailto:${order.buyerEmail}`} className="font-bold text-ink-soft underline hover:text-brand">
              {order.buyerEmail}
            </a>{' '}
            · placed {formatDate(order.createdAt)} · last change {timeAgo(order.updatedAt)}
          </p>
        </div>
        <div className="w-full min-w-56 sm:w-auto sm:min-w-72">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={order.status} />
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${unpaid ? 'bg-bg-soft text-muted' : 'bg-ok-soft text-ok'}`}>
              {unpaid ? 'Not paid' : order.paymentStatus === 'refunded' ? 'Refunded' : order.paymentStatus === 'partially_refunded' ? 'Partly refunded' : 'Paid'}
            </span>
            <span className="tabular text-sm font-extrabold text-ink">{money(order.totalCents)}</span>
          </div>
          <div className="mt-3">
            <StatusSteps status={order.status} kind={order.kind} />
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,23rem)] lg:items-start">
        <div className="space-y-5">
          <ToDo order={order} />
          <Work title={order.kind === 'custom' ? 'Design and price' : 'Order controls'}>
            {quoteable && requestView ? (
              // A first price goes with the design. A second one replaces the first (the buyer asked for a change).
              <QuoteArea
                quotedId={quoted?.id}
                orderId={order.id}
                request={requestView}
                rates={rates}
                materials={materials}
                suggestedCents={order.status === 'awaiting_approval' ? price.itemsCents : suggested}
                canQuote={order.status !== 'awaiting_approval'}
                totalCents={price.totalCents}
              />
            ) : (
              <p className="text-sm leading-relaxed text-ink-soft">{order.kind === 'custom' ? 'This order is paid for. The design is settled.' : 'Shop items have their price on the page. Nothing to quote.'}</p>
            )}
          </Work>

          <Work title="Status, shipping and refunds">
            <StatusPanel
              orderId={order.id}
              status={order.status}
              paid={!unpaid}
              totalCents={order.totalCents}
              refunded={refundedCents(order)}
              carrier={order.carrier}
              trackingNumber={order.trackingNumber}
            />
          </Work>

          <Work title="Printing" icon="printer">
            <OrderPrinting orderId={order.id} whyNot={notQueueable(order)} jobs={jobs} printers={printers} profiles={profiles} material={order.request?.material ?? null} />
          </Work>

          {request ? <RequestCard order={order} request={request} /> : <ItemsCard order={order} />}
          {designs.length > 0 && <DesignsCard order={order} designs={designs} current={quoted} />}
          <PaymentCard order={order} />
          <Timeline events={events} />
        </div>

        <aside className="grid gap-5 lg:sticky lg:top-24">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-lg font-extrabold text-ink">Conversation</h2>
              <span className="text-xs font-bold text-muted">{order.buyerName}</span>
            </div>
            <OrderChat orderId={order.id} initial={messages} viewer="maker" myName={maker.name} theirName={order.buyerName} canReply className="h-[32rem] lg:h-[calc(100dvh-16rem)]" />
          </div>
        </aside>
      </div>
    </PageWidth>
  );
}

/** What is left for the maker to do, in one box at the top. */
function ToDo({ order }: { order: Order }) {
  const flags = order.breakdown.flags ?? [];
  const todo = (() => {
    switch (order.status) {
      case 'submitted':
        return order.kind === 'custom'
          ? ['A new request.', 'Read it and the photos, then start on the design.']
          : ['Waiting for payment.', 'Nothing to do until it is paid; it joins the queue by itself then.'];
      case 'designing':
        return ['In hand.', 'Finish the model and send the design with the price.'];
      case 'awaiting_approval':
        return ['With the buyer.', 'They approve it and pay, or ask for a change here.'];
      case 'queued':
        return ['Paid and in the queue.', 'Send it to a printer below. It starts once you approve the job and confirm the bed is clear on the dashboard.'];
      case 'printing':
        return ['Printing.', 'It moves on to Quality check by itself when the last copy is off the printer.'];
      case 'quality_check':
        return ['To check.', 'Check the layers, the size and the finish, then mark it shipped.'];
      case 'shipped':
        return ['On its way.', `Sent with ${carrierById(order.carrier).label}, ${order.trackingNumber}.`];
      case 'delivered':
        return ['Delivered.', 'Nothing left to do.'];
      default:
        return ['Cancelled.', order.cancelReason ?? ''];
    }
  })();
  const fresh = order.status === 'submitted' && order.kind === 'custom';
  return (
    <Work title="To do" needed={fresh || flags.length > 0}>
      <p className="text-sm font-extrabold text-ink">{todo[0]}</p>
      <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{todo[1]}</p>
      {flags.length > 0 && (
        <div className="mt-3 space-y-1.5 rounded-xl border border-warn/30 bg-warn-soft px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-sm font-extrabold text-ink">
            <Flag className="h-4 w-4 text-warn" /> Flagged for a look
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink">
            {flags.map((flag, index) => (
              <li key={index}>{flag}</li>
            ))}
          </ul>
        </div>
      )}
      {fresh && (
        <div className="mt-4">
          <StartButton orderId={order.id} />
        </div>
      )}
    </Work>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
      <dt className="text-xs font-bold uppercase tracking-wider text-muted">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">{children}</dd>
    </div>
  );
}

function RequestCard({ order, request }: { order: Order; request: NonNullable<Order['request']> }) {
  const shape = getTemplate(request.shape);
  return (
    <Work title="What was asked for">
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{request.description}</p>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        <Fact label="Used for">{request.use || '—'}</Fact>
        <Fact label="Measurements">{request.measurements || '—'}</Fact>
        <Fact label="Heat">{HEAT_OPTIONS.find((o) => o.id === request.heat)?.label ?? '—'}</Fact>
        <Fact label="Load">{LOAD_OPTIONS.find((o) => o.id === request.load)?.label ?? '—'}</Fact>
        <Fact label="Material and colour">
          {MATERIALS[request.material].label} · {colorById(request.color).label} · {request.quantity} {request.quantity === 1 ? 'copy' : 'copies'}
        </Fact>
        <Fact label="Drafted from">{shape ? shape.label : 'No model, described only'}</Fact>
        {request.size && (
          <Fact label="Rough size">
            {request.size.length} × {request.size.width} × {request.size.height} mm
          </Fact>
        )}
        <Fact label="Declared">{request.rulerConfirmed ? 'Ruler in frame' : 'No ruler confirmed'} · {request.safetyConfirmed ? 'Not safety-critical' : 'Not confirmed'}</Fact>
      </dl>
      {order.noteToMaker && (
        <p className="mt-3 rounded-xl border border-line px-3.5 py-2.5 text-sm leading-relaxed text-ink">
          <span className="font-extrabold">Note from the buyer: </span>
          {order.noteToMaker}
        </p>
      )}
      {request.files.length > 0 && (
        <>
          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-muted">Photos ({request.files.length})</p>
          <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {request.files.map((id, index) => (
              <li key={id}>
                <a href={fileUrl(id)} target="_blank" rel="noopener" className="group block overflow-hidden rounded-xl bg-surface-2" aria-label={`Open photo ${index + 1} in full`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(id, { thumbnail: true })} alt={`Photo ${index + 1}`} loading="lazy" className="aspect-square w-full object-cover transition group-hover:scale-[1.03]" />
                  {request.angles[index] && <span className="block bg-carbon px-2 py-1 text-center text-[11px] font-bold leading-tight text-paper">{request.angles[index]}</span>}
                </a>
              </li>
            ))}
          </ul>
          {request.angles.length === 0 && <p className="mt-1.5 text-xs text-muted">The sides were not labelled. Angles to ask for: {PHOTO_ANGLES.slice(0, 5).join(', ')}.</p>}
        </>
      )}
    </Work>
  );
}

function ItemsCard({ order }: { order: Order }) {
  return (
    <Work title="What was ordered">
      <ul className="space-y-4">
        {order.items.map((item, index) => (
          <li key={`${item.productId}-${index}`} className="flex flex-col gap-3 sm:flex-row">
            <div className="relative h-40 w-40 shrink-0 overflow-hidden rounded-xl border border-line bg-surface-2">
              <ModelViewer url={`/api/orders/${order.id}/model?item=${index}`} color="#ff7a45" label={item.name} spin />
            </div>
            <div className="min-w-0">
              {item.slug ? (
                <Link href={`/shop/${item.slug}`} className="tap font-extrabold text-ink no-underline hover:text-brand">
                  {item.name}
                </Link>
              ) : (
                <span className="font-extrabold text-ink">{item.name}</span>
              )}
              <p className="text-sm text-ink-soft">{item.summary}</p>
              <p className="tabular mt-1 text-sm text-muted">
                {item.quantity} × <Money cents={item.unitCents} />
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Work>
  );
}

function DesignsCard({ order, designs, current }: { order: Order; designs: Design[]; current: Design | null }) {
  return (
    <Work title="Versions of the model">
      <ul className="space-y-3">
        {designs.map((design) => {
          const shape = getTemplate(design.shape);
          const isCurrent = design.id === current?.id;
          return (
            <li key={design.id} className={`rounded-xl border p-3 ${isCurrent ? 'border-brand bg-brand-soft/40' : 'border-line'}`}>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-extrabold text-ink">Version {design.version}</span>
                <span className="rounded-full bg-bg-soft px-2 py-0.5 text-xs font-bold text-ink-soft">{design.by === 'maker' ? 'maker' : "buyer's draft"}</span>
                {isCurrent && <span className="rounded-full bg-carbon px-2 py-0.5 text-xs font-bold text-paper">{order.approvedDesignId === design.id ? 'Approved' : 'The one being quoted'}</span>}
                <span className="text-xs text-muted">{formatDate(design.createdAt)}</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {shape ? shape.label : design.files.map((f) => f.name).join(', ') || 'No model'}
                {design.note ? ` · ${design.note}` : ''}
              </p>
              <div className="relative mt-2 h-56 overflow-hidden rounded-xl bg-surface-2">
                <ModelViewer url={`/api/orders/${order.id}/model?design=${design.id}`} color={colorById(order.request?.color).hex} label={`Version ${design.version}`} />
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs font-bold">
                <a href={`/api/designs/${design.id}/file?format=step`} className="text-brand underline">
                  STEP
                </a>
                <a href={`/api/designs/${design.id}/file?format=stl`} className="text-brand underline">
                  STL
                </a>
                <a href={`/api/designs/${design.id}/file?format=3mf`} className="text-brand underline">
                  3MF
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </Work>
  );
}

function PaymentCard({ order }: { order: Order }) {
  const price = currentPrice(order);
  return (
    <Work title="Payment and delivery">
      <dl className="space-y-1.5 text-sm">
        <div className="flex justify-between text-ink-soft">
          <dt>Design and printing</dt>
          <dd className="tabular">
            <Money cents={price.itemsCents} />
          </dd>
        </div>
        <div className="flex justify-between text-ink-soft">
          <dt>Shipping</dt>
          <dd className="tabular">{price.shippingCents === 0 ? 'Free' : <Money cents={price.shippingCents} />}</dd>
        </div>
        <div className="flex justify-between pt-1 text-base font-extrabold text-ink">
          <dt>Total</dt>
          <dd className="tabular">
            <Money cents={price.totalCents} />
          </dd>
        </div>
        {refundedCents(order) > 0 && (
          <div className="flex justify-between text-ok">
            <dt>Refunded</dt>
            <dd className="tabular">
              <Money cents={refundedCents(order)} />
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-2 text-xs text-muted">
        {order.paidAt ? `Paid ${formatDate(order.paidAt)}${order.stripePaymentIntent ? ' by card' : ''}.` : 'Not paid.'}
        {order.stripePaymentIntent && <span className="block break-all font-mono">Stripe payment: {order.stripePaymentIntent}</span>}
      </p>
      {order.shipTo ? (
        <address className="mt-3 rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm not-italic leading-relaxed text-ink">
          <span className="font-extrabold">{order.shipTo.name}</span>
          <br />
          {order.shipTo.line1}
          {order.shipTo.line2 && (
            <>
              <br />
              {order.shipTo.line2}
            </>
          )}
          <br />
          {[order.shipTo.city, order.shipTo.region, order.shipTo.postalCode, order.shipTo.country].filter(Boolean).join(', ')}
        </address>
      ) : (
        <p className="mt-3 text-xs text-muted">No address yet: the buyer gives it when paying.</p>
      )}
      {order.cancelledAt && <p className="mt-2 text-xs text-muted">Cancelled {formatDate(order.cancelledAt)}. {order.cancelReason}</p>}
    </Work>
  );
}

function Timeline({ events }: { events: Awaited<ReturnType<typeof listEvents>> }) {
  return (
    <Work title="Timeline">
      <ol className="ml-1 space-y-4 border-l-2 border-line pl-5">
        {events.map((event) => (
          <li key={event.id} className="relative">
            <span className={`absolute -left-[1.69rem] top-1.5 h-3 w-3 rounded-full ring-4 ring-bg ${event.internal ? 'bg-warn' : 'bg-brand'}`} aria-hidden="true" />
            <p className="text-sm font-extrabold text-ink">
              {event.title}
              {event.internal && <span className="ml-2 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-bold text-warn">Only the maker sees this</span>}
            </p>
            {event.body && <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{event.body}</p>}
            <p className="mt-0.5 text-xs text-muted">{formatDate(event.createdAt)}</p>
          </li>
        ))}
      </ol>
    </Work>
  );
}
