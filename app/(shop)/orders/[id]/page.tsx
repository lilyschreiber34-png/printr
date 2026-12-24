// One order: where it is, what happens next, the design to approve or keep,
// the parcel to follow, and the conversation with the maker.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { cache, type ReactNode } from 'react';
import { ApproveButton, CancelButton, NoteEditor, OrderRefresher, PayButton, PayWithAddress, ReceivedButton } from '@/components/order-actions';
import { OrderChat } from '@/components/order-chat';
import { OrderProgress } from '@/components/order-printing';
import { StatusBadge, StatusSteps } from '@/components/order-status';
import { Alert, Button, Card, Money, PageWidth } from '@/components/ui';
import { ModelViewer } from '@/components/model-viewer';
import { getTemplate } from '@/lib/cad/parts';
import { isMaker, requireUser } from '@/lib/auth';
import { listMessages } from '@/lib/chat';
import { formatDate, money } from '@/lib/client';
import { listDesigns, type Design } from '@/lib/designs';
import { fileUrl } from '@/lib/files';
import { MATERIALS, colorById } from '@/lib/materials';
import { COUNTRIES, HEAT_OPTIONS, LOAD_OPTIONS, STATUS_LABEL, STATUS_NOTE, cancelTerms, currentPrice, listEvents, orderFor, refundedCents, type Order } from '@/lib/orders';
import { orderProgress } from '@/lib/print-progress';
import { carrierById } from '@/lib/shipping';

type Context = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// Asked for by the page and by its title: read once.
const findOrder = cache((userId: string, role: string, id: string) => orderFor({ id: userId, role: role as 'buyer' | 'maker', bannedAt: null }, id));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const user = await requireUser();
  const order = await findOrder(user.id, user.role, (await params).id);
  return { title: order ? `Order #${order.number}` : 'Order', robots: { index: false } };
}

export default async function OrderPage({ params, searchParams }: Context) {
  const user = await requireUser();
  const order = await findOrder(user.id, user.role, (await params).id);
  if (!order) notFound();
  const query = await searchParams;
  const maker = isMaker(user) && order.buyerId !== user.id;
  const events = await listEvents(order.id, maker ? 'maker' : 'buyer');
  const designs = order.kind === 'custom' ? await listDesigns(order.id) : [];
  const [messages, progress] = await Promise.all([listMessages(order.id, { limit: 80 }), orderProgress(order)]);
  const price = currentPrice(order);
  // Only a custom request is ever estimated: a shop order's price is fixed when it is placed.
  const estimate = price.isEstimate && order.kind === 'custom';
  const designId = order.breakdown.final?.designId ?? order.approvedDesignId ?? designs.at(-1)?.id ?? null;
  const finished = order.status === 'delivered' || order.status === 'cancelled';
  const justPaid = query.paid === '1' && order.paymentStatus !== 'unpaid';

  return (
    <PageWidth className="py-6 lg:py-10">
      <OrderRefresher orderId={order.id} updatedAt={order.updatedAt} active={!finished} />

      <nav aria-label="Breadcrumb" className="-mt-2 text-sm text-muted">
        <Link href="/orders" className="tap font-bold text-ink-soft no-underline hover:text-brand">
          Your orders
        </Link>
        <span aria-hidden="true"> / </span>
        <span className="tap font-bold text-ink">#{order.number}</span>
      </nav>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-extrabold uppercase tracking-wider text-brand">{order.kind === 'custom' ? 'Custom request' : 'Shop order'}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">{order.title}</h1>
          <p className="mt-1.5 text-sm text-muted">
            Placed {formatDate(order.createdAt)} · {order.kind === 'custom' ? (order.request?.files.length ? 'from your photos and measurements' : 'from your description') : 'made to order'}
          </p>
        </div>
        <div className="w-full min-w-56 sm:w-auto sm:min-w-72">
          <StatusBadge status={order.status} />
          <div className="mt-3">
            <StatusSteps status={order.status} kind={order.kind} />
          </div>
        </div>
      </header>

      {justPaid && (
        <div className="mb-6">
          <Alert tone="success" title="Payment received">
            Your order is in the print queue. It starts when a printer is free and its bed is clear, and you can follow it here.
          </Alert>
        </div>
      )}
      {!justPaid && query.sent === '1' && (
        <div className="mb-6">
          <Alert tone="success" title="Request sent">
            A maker will look at it and start on the model. You will get a message here when the design and price are ready for you to approve.
          </Alert>
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-6">
          <section className="order-1 space-y-4" aria-label="What happens next">
            <NowCard order={order} designId={designId} hasDesign={designs.length > 0} name={user.name} />
            <OrderProgress orderId={order.id} initial={progress} active={!finished} />
          </section>

          <div className="order-3 space-y-6">
            {order.kind === 'product' && <ItemsCard order={order} />}
            {order.request && <RequestCard order={order} />}
            {designs.length > 0 && <DesignCard order={order} designs={designs} designId={designId} />}
            <Card className="p-5 sm:p-6">
              <h2 className="text-xl font-extrabold text-ink">Delivery</h2>
              {order.shipTo ? (
                <>
                  <address className="mt-3 text-sm not-italic leading-relaxed text-ink-soft">
                    <span className="font-bold text-ink">{order.shipTo.name}</span>
                    <br />
                    {order.shipTo.line1}
                    {order.shipTo.line2 && (
                      <>
                        <br />
                        {order.shipTo.line2}
                      </>
                    )}
                    <br />
                    {order.shipTo.region ? `${order.shipTo.city}, ${order.shipTo.region} ${order.shipTo.postalCode}` : `${order.shipTo.city} ${order.shipTo.postalCode}`}
                    <br />
                    {COUNTRIES.find(([code]) => code === order.shipTo?.country)?.[1] ?? order.shipTo.country}
                  </address>
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-muted">Note for the maker</p>
                    <p className="mt-1 text-sm leading-relaxed text-ink-soft">{order.noteToMaker || 'None yet.'}</p>
                    {order.status !== 'cancelled' && order.status !== 'shipped' && order.status !== 'delivered' && (
                      <div className="mt-2">
                        <NoteEditor orderId={order.id} initial={order.noteToMaker ?? ''} />
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <p className="mt-2 text-sm text-muted">The delivery address is given when you pay, after the design is approved.</p>
              )}
            </Card>
            <Card className="p-5 sm:p-6">
              <h2 className="text-xl font-extrabold text-ink">Payment</h2>
              <dl className="mt-3 space-y-1.5 text-sm">
                <Row label={estimate ? 'Items (estimated)' : 'Items'} value={<Money cents={price.itemsCents} />} />
                <Row label="Shipping" value={price.shippingCents === 0 ? 'Free' : <Money cents={price.shippingCents} />} />
                <Row label={estimate ? 'Estimated total' : 'Total'} value={<Money cents={price.totalCents} />} strong />
                {order.refund && refundedCents(order) > 0 && <Row label="Refunded" value={<span className="text-ok">− <Money cents={refundedCents(order)} /></span>} />}
              </dl>
              <div className="mt-3 space-y-1.5 border-t border-line pt-3 text-sm text-ink-soft">
                {order.paymentStatus === 'unpaid' && <p>{order.status === 'cancelled' ? 'Nothing was charged.' : 'Not paid yet.'}</p>}
                {order.paidAt && <p>Paid {formatDate(order.paidAt)}.</p>}
                {estimate && order.paymentStatus === 'unpaid' && order.status !== 'cancelled' && (
                  <p className="text-muted">This is an estimate. The final price comes with the design, for you to approve.</p>
                )}
                {!price.isEstimate && order.paymentStatus === 'unpaid' && order.status !== 'cancelled' && price.validUntil && (
                  <p className="text-muted">The price holds until {formatDate(price.validUntil)}.</p>
                )}
                {order.refund?.entries.map((entry, index) => (
                  <p key={index}>
                    <span className="font-bold text-ink">{money(entry.amountCents)}</span> returned {formatDate(entry.at)}. {entry.reason}
                  </p>
                ))}
              </div>
              <Link href="/refund-policy" className="tap mt-3 text-sm font-bold text-brand no-underline hover:underline">
                Refund policy
              </Link>
            </Card>
            <Card className="p-5 sm:p-6">
              <h2 className="text-xl font-extrabold text-ink">Timeline</h2>
              <ol className="mt-4 space-y-4 border-l-2 border-line pl-5">
                {events.map((event) => (
                  <li key={event.id} className="relative">
                    <span className="absolute -left-[1.69rem] top-1.5 h-3 w-3 rounded-full bg-brand ring-4 ring-bg" aria-hidden="true" />
                    <p className="text-sm font-extrabold text-ink">{event.title}</p>
                    {event.body && <p className="mt-0.5 text-sm leading-relaxed text-ink-soft">{event.body}</p>}
                    <p className="mt-0.5 text-xs text-muted">{formatDate(event.createdAt)}</p>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
        </div>

        <aside id="chat" className="order-2 scroll-mt-24 lg:sticky lg:top-24 lg:w-[24rem] lg:shrink-0" aria-label="Conversation">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-lg font-extrabold text-ink">Messages</h2>
              <span className="text-xs font-bold text-muted">{maker ? order.buyerName : 'You and the maker'}</span>
            </div>
            <OrderChat orderId={order.id} initial={messages} viewer={maker ? 'maker' : 'buyer'} myName={user.name} theirName={maker ? order.buyerName : 'The maker'} canReply className="h-[70dvh] lg:h-[calc(100dvh-9.5rem)]" />
          </Card>
          <p className="mt-2 px-1 text-xs leading-relaxed text-muted">Every message is saved with this order. Photos, sketches and files can be attached. Enter sends; Shift+Enter adds a line.</p>
        </aside>
      </div>
    </PageWidth>
  );
}

function Row({ label, value, strong = false }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 ${strong ? 'pt-1 text-base font-extrabold text-ink' : 'text-ink-soft'}`}>
      <dt>{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  );
}

/** The card at the top: what is happening, and the one thing the buyer can do about it. */
function NowCard({ order, designId, hasDesign, name }: { order: Order; designId: string | null; hasDesign: boolean; name: string }) {
  const price = currentPrice(order);
  const unpaid = order.paymentStatus === 'unpaid';

  if (order.status === 'cancelled') {
    return (
      <Alert tone="warning" title="This order was cancelled">
        {order.cancelReason || 'It was cancelled before anything printed.'}
        {order.paymentStatus !== 'unpaid' && refundedCents(order) > 0 && ' What you paid has been returned to the card you paid with.'}
      </Alert>
    );
  }

  // The design and the price are ready: this is the moment the buyer decides.
  if (order.status === 'awaiting_approval' && !order.approvedAt && unpaid) {
    return (
      <Card className="overflow-hidden">
        <div className="grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="relative min-h-64 bg-surface-2 md:min-h-[26rem]">
            {designId && <ModelViewer url={`/api/orders/${order.id}/model?design=${designId}`} color={colorById(order.request?.color).hex} label="The design for your approval" spin />}
            {!designId && (
              <p className="px-6 py-10 text-center text-sm leading-relaxed text-muted">The maker priced this from your photos and measurements. There is no 3D model to turn yet.</p>
            )}
          </div>
          <div className="space-y-4 p-5 sm:p-6">
            <p className="text-sm font-extrabold uppercase tracking-wider text-warn">Your approval is needed</p>
            <p className="text-sm leading-relaxed text-ink-soft">
              {hasDesign ? 'Turn the model and check the size, the material and the colour. If it is right, approve it and pay.' : 'Read the price below. If it is right, approve it and pay.'} Not right? Say so in the messages and it will be changed.
            </p>
            <dl className="space-y-1.5 rounded-xl bg-surface-2 p-4 text-sm">
              <Row label="Design and printing" value={<Money cents={price.itemsCents} />} />
              <Row label="Shipping" value={price.shippingCents === 0 ? 'Free' : <Money cents={price.shippingCents} />} />
              <Row label="Total" value={<Money cents={price.totalCents} />} strong />
            </dl>
            {order.quoteNote && <p className="rounded-xl border border-line px-3.5 py-2.5 text-sm leading-relaxed text-ink-soft">{order.quoteNote}</p>}
            {price.validUntil && <p className="text-xs text-muted">This price holds until {formatDate(price.validUntil)}.</p>}
            {/* A custom request has no address until now: it is asked for here, with the approval. */}
            {order.shipTo ? (
              <ApproveButton orderId={order.id} designId={designId} label="Approve and pay" />
            ) : (
              <PayWithAddress orderId={order.id} designId={designId} label="Approve and pay" name={name} countries={COUNTRIES} />
            )}
            <Button variant="secondary" href="#chat" className="w-full">
              Ask for a change
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  if (unpaid && order.approvedAt) {
    return (
      <Card className="space-y-4 p-5 sm:p-6">
        <p className="text-sm font-extrabold uppercase tracking-wider text-brand">Design approved</p>
        <p className="text-sm leading-relaxed text-ink-soft">You approved the design and the price. Pay to put the order in the print queue.</p>
        <p className="tabular text-3xl font-extrabold text-ink">
          <Money cents={price.totalCents} />
          <span className="ml-2 text-sm font-bold text-muted">including shipping</span>
        </p>
        {order.shipTo ? <PayButton orderId={order.id} label="Pay now" /> : <PayWithAddress orderId={order.id} label="Pay now" name={name} countries={COUNTRIES} />}
      </Card>
    );
  }

  // Shop orders are paid for at once; nothing is printed for an unpaid order.
  if (unpaid && order.kind === 'product') {
    return (
      <Card className="space-y-4 p-5 sm:p-6">
        <p className="text-sm font-extrabold uppercase tracking-wider text-brand">Not paid yet</p>
        <p className="text-sm leading-relaxed text-ink-soft">The price is fixed. Pay and the order joins the print queue.</p>
        <p className="tabular text-3xl font-extrabold text-ink">
          <Money cents={price.totalCents} />
          <span className="ml-2 text-sm font-bold text-muted">including shipping</span>
        </p>
        <PayButton orderId={order.id} label="Pay now" />
        <CancelButton orderId={order.id} note="Nothing has been charged." />
      </Card>
    );
  }

  if (order.status === 'shipped') {
    const carrier = carrierById(order.carrier);
    return (
      <Card className="space-y-4 p-5 sm:p-6">
        <p className="text-sm font-extrabold uppercase tracking-wider text-ok">On its way</p>
        <p className="text-sm leading-relaxed text-ink-soft">
          Sent {order.shippedAt && `on ${formatDate(order.shippedAt)} `}
          with {carrier.label}.
        </p>
        <div className="rounded-xl bg-surface-2 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Tracking number</p>
          <p className="tabular mt-0.5 text-xl font-extrabold text-ink">{order.trackingNumber}</p>
          {order.trackingUrl && (
            <a href={order.trackingUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex h-11 items-center rounded-xl bg-brand px-5 font-bold text-on-brand no-underline hover:bg-brand-hover">
              Follow the parcel ↗
            </a>
          )}
        </div>
        <ReceivedButton orderId={order.id} />
      </Card>
    );
  }

  if (order.status === 'delivered') {
    return (
      <Card className="space-y-4 p-5 sm:p-6">
        <p className="text-sm font-extrabold uppercase tracking-wider text-ok">Delivered</p>
        <p className="text-sm leading-relaxed text-ink-soft">
          {order.deliveredAt ? `It arrived on ${formatDate(order.deliveredAt)}. ` : 'It has arrived. '}Thank you. If anything is not right, say so in the messages: prints that fail in normal use are replaced.
        </p>
        <div className="flex flex-wrap gap-2">
          {order.items[0]?.slug && (
            <Button variant="secondary" href={`/shop/${order.items[0].slug}`}>
              Order it again
            </Button>
          )}
          <Button variant="secondary" href="/shop">
            Back to the shop
          </Button>
        </div>
      </Card>
    );
  }

  // In the workshop: queued, printing, being checked. (Or a custom request still being modelled.)
  const terms = cancelTerms(order);
  const waiting = order.status === 'submitted' || order.status === 'designing';
  const beingPrinted = order.status === 'printing';
  return (
    <Card className="space-y-4 p-5 sm:p-6">
      <p className="text-sm font-extrabold uppercase tracking-wider text-brand">{STATUS_LABEL[order.status]}</p>
      <p className="text-base leading-relaxed text-ink-soft">
        {beingPrinted ? 'Your item is on the printer. Follow it below; the timelapse is kept with this order.' : STATUS_NOTE[order.status]}
      </p>
      {waiting && (
        <ul className="space-y-1.5 text-sm leading-relaxed text-ink-soft">
          <li>Nothing is charged yet. You pay after you have approved the design and the price.</li>
          {price.isEstimate && price.totalCents > 0 && (
            <li>
              The estimate is <span className="font-bold text-ink">{money(price.totalCents)}</span> including shipping. The final price comes with the design.
            </li>
          )}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {order.paidAt && <span className="text-xs font-semibold text-muted">Paid {formatDate(order.paidAt)}</span>}
        {terms.ok && <CancelButton orderId={order.id} note={terms.note} />}
      </div>
    </Card>
  );
}

function ItemsCard({ order }: { order: Order }) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-xl font-extrabold text-ink">What you ordered</h2>
      <ul className="mt-3 divide-y divide-line">
        {order.items.map((item, index) => (
          <li key={`${item.productId}-${index}`} className="flex items-start justify-between gap-4 py-3">
            <div className="min-w-0">
              {item.slug ? (
                    <Link href={`/shop/${item.slug}`} className="tap font-extrabold text-ink no-underline hover:text-brand">
                  {item.name}
                </Link>
              ) : (
                <span className="font-extrabold text-ink">{item.name}</span>
              )}
              <p className="text-sm text-ink-soft">{item.summary}</p>
              <p className="tabular text-xs text-muted">
                {item.quantity} × <Money cents={item.unitCents} />
              </p>
            </div>
            <span className="tabular shrink-0 font-extrabold text-ink">
              <Money cents={item.unitCents * item.quantity} />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RequestCard({ order }: { order: Order }) {
  const request = order.request!;
  const material = MATERIALS[request.material] ?? MATERIALS.pla;
  const heat = HEAT_OPTIONS.find((option) => option.id === request.heat)?.label;
  const load = LOAD_OPTIONS.find((option) => option.id === request.load)?.label;
  const facts: [string, string | null | undefined][] = [
    ['What it is used for', request.use],
    ['Heat', heat],
    ['Load', load],
    ['Measurements', request.measurements],
  ];
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-xl font-extrabold text-ink">What you asked for</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-soft">{request.description}</p>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="rounded-xl bg-surface-2 px-3.5 py-2.5">
              <dt className="text-xs font-bold uppercase tracking-wider text-muted">{label}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-ink">{value}</dd>
            </div>
          ))}
        <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
          <dt className="text-xs font-bold uppercase tracking-wider text-muted">Material and colour</dt>
          <dd className="mt-0.5 flex items-center gap-2 text-sm font-bold text-ink">
            <span className="h-4 w-4 rounded-full ring-1 ring-black/15" style={{ background: colorById(request.color).hex }} aria-hidden="true" />
            {material.label} · {colorById(request.color).label} · {request.quantity} {request.quantity === 1 ? 'copy' : 'copies'}
          </dd>
        </div>
        {request.size && (
          <div className="rounded-xl bg-surface-2 px-3.5 py-2.5">
            <dt className="text-xs font-bold uppercase tracking-wider text-muted">Rough size</dt>
            <dd className="tabular mt-0.5 text-sm font-bold text-ink">
              {request.size.length} × {request.size.width} × {request.size.height} mm
            </dd>
          </div>
        )}
      </dl>
      {request.files.length > 0 && (
        <>
          <p className="mt-4 text-xs font-bold uppercase tracking-wider text-muted">Photos ({request.files.length})</p>
          <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {request.files.map((id) => (
              <li key={id}>
                <a href={fileUrl(id)} target="_blank" rel="noopener" className="block overflow-hidden rounded-xl bg-surface-2" aria-label="Open photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(id, { thumbnail: true })} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                </a>
              </li>
            ))}
          </ul>
          {request.angles.length > 0 && <p className="mt-2 text-xs leading-relaxed text-muted">Shown: {request.angles.join(' · ')}</p>}
        </>
      )}
    </Card>
  );
}

function DesignCard({ order, designs, designId }: { order: Order; designs: Design[]; designId: string | null }) {
  const unlocked = order.paymentStatus !== 'unpaid';
  const current = designs.find((d) => d.id === designId) ?? designs.at(-1)!;
  const shape = getTemplate(current.shape);
  return (
    <Card className="overflow-hidden">
      <div className="p-5 sm:p-6">
        <h2 className="text-xl font-extrabold text-ink">The model</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          Version {current.version} of {designs.length} · {current.by === 'maker' ? 'reviewed and fixed by the maker' : 'your draft'}
          {shape ? ` · ${shape.label}` : ''}.{current.note ? ` ${current.note}` : ''}
        </p>
      </div>
      <div className="relative h-72 border-y border-line bg-surface-2 sm:h-96">
        <ModelViewer url={`/api/orders/${order.id}/model?design=${current.id}`} color={colorById(order.request?.color).hex} label={`Version ${current.version} of the model`} />
      </div>
      <div className="p-5 sm:p-6">
        {designs.length > 1 && (
          <ul className="mb-4 flex flex-wrap gap-2 text-xs">
            {designs.map((design) => (
              <li key={design.id} className={`rounded-full px-3 py-1 font-bold ${design.id === current.id ? 'bg-carbon text-paper' : 'bg-surface-2 text-ink-soft'}`}>
                v{design.version} · {design.by === 'maker' ? 'maker' : 'your draft'}
              </li>
            ))}
          </ul>
        )}
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-muted">Keep the files</h3>
        {unlocked ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <a href={`/api/designs/${current.id}/file?format=step`} className="inline-flex h-11 items-center rounded-full bg-carbon px-4 font-bold text-paper no-underline hover:bg-carbon-deep">
              STEP <span className="ml-2 text-xs font-semibold opacity-70">editable CAD</span>
            </a>
            <a href={`/api/designs/${current.id}/file?format=stl`} className="inline-flex h-11 items-center rounded-xl border border-line-strong px-4 font-bold text-ink no-underline hover:border-ink-soft">
              STL <span className="ml-2 text-xs font-semibold text-muted">for printing</span>
            </a>
            <a href={`/api/designs/${current.id}/file?format=3mf`} className="inline-flex h-11 items-center rounded-xl border border-line-strong px-4 font-bold text-ink no-underline hover:border-ink-soft">
              3MF <span className="ml-2 text-xs font-semibold text-muted">for printing</span>
            </a>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">The STEP, STL and 3MF files are yours to download once the order is paid for.</p>
        )}
      </div>
    </Card>
  );
}
