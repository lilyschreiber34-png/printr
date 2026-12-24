'use client';

// The checkout page: where the parcel goes, and the total as the server
// works it out. The browser never sends a price; it sends what is in the
// cart and the server prices every line again.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AddressFields, addressProblems, EMPTY_ADDRESS, type Address } from '@/components/address-fields';
import { useCart } from '@/components/cart';
import { Alert, Button, Card, Empty, Field, Money, Spinner } from '@/components/ui';
import { ApiError, api } from '@/lib/client';

interface PricedItem {
  productId: string;
  name: string;
  slug: string;
  quantity: number;
  unitCents: number;
  lineCents: number;
  summary: string;
}

interface Priced {
  items: PricedItem[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
}

export function CheckoutForm({
  name,
  email,
  countries,
  leadDays,
  notice,
  setupFeeCents,
  previewPayments,
}: {
  name: string;
  email: string;
  countries: [string, string][];
  leadDays: number;
  notice: string;
  /** Charged once per order, whatever is in it. */
  setupFeeCents: number;
  /** True when "Pay" records a payment without a card, because the site is not live yet. */
  previewPayments: boolean;
}) {
  const { items, ready, clear, setOpen } = useCart();
  const router = useRouter();
  const [address, setAddress] = useState<Address>({ ...EMPTY_ADDRESS, name });
  const [note, setNote] = useState('');
  // The server's answer, kept with the lines it was asked for: an answer about an earlier cart is no answer.
  const [answer, setAnswer] = useState<{ forLines: string; priced: Priced | null; problem: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ message: string; orderId?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // The lines of the cart, in the shape the server prices.
  const lines = items.map((item) => ({ productId: item.productId, quantity: item.quantity, options: item.options }));
  const signature = JSON.stringify(lines);
  // What stands for the cart as it is now. Until the server has answered for these very lines, the total is being confirmed.
  const priced = answer?.forLines === signature ? answer.priced : null;
  const priceProblem = answer?.forLines === signature ? answer.problem : '';
  const pricing = ready && items.length > 0 && answer?.forLines !== signature;

  // Ask the server what the cart comes to, every time the cart changes.
  useEffect(() => {
    if (!ready || items.length === 0) return;
    const controller = new AbortController();
    api<Priced>('/api/estimate', { body: { lines }, signal: controller.signal })
      .then((result) => setAnswer({ forLines: signature, priced: result, problem: '' }))
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setAnswer({ forLines: signature, priced: null, problem: caught instanceof Error ? caught.message : 'The total could not be confirmed.' });
      });
    return () => controller.abort();
    // The signature stands in for the lines, so this runs once per change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, signature]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!priced || busy) return;
    // Anything left empty is pointed out all at once; the server has the last word on the rest.
    const missing = addressProblems(address);
    setErrors(missing);
    setProblem(null);
    if (Object.keys(missing).length > 0) return;
    setBusy(true);
    try {
      const made = await api<{ order: { id: string; link: string } }>('/api/orders', { body: { lines, shipTo: address, note } });
      const link = made.order.link;
      try {
        const paid = await api<{ demo?: boolean; url?: string }>(`/api/orders/${made.order.id}/pay`, { body: {} });
        // The order is placed: the cart has done its job, whichever way the payment goes.
        clear();
        if (paid.url) {
          window.location.assign(paid.url);
          return;
        }
        router.push(`${link}?paid=1`);
        router.refresh();
      } catch (caught) {
        // Saved but not paid: say so, and point at the order, where "Pay" still works.
        const message = caught instanceof Error ? caught.message : 'The payment could not be started.';
        setProblem({ message, orderId: made.order.id });
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.field) setErrors({ [caught.field]: caught.message });
      else setProblem({ message: caught instanceof Error ? caught.message : 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <div className="flex justify-center py-24">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <Empty icon="🧺" title="Your cart is empty" action={<Button href="/shop">Browse the shop</Button>}>
        Pick something from the shelf, or describe the part you need and it will be modelled for you.{' '}
        <Link href="/custom" className="font-bold text-brand underline">
          Start a custom request
        </Link>
      </Empty>
    );
  }

  // Until the server answers, show what the product pages worked out.
  const shown: Priced = priced ?? {
    items: items.map((item) => ({ ...item, unitCents: item.unitCents, lineCents: item.unitCents * item.quantity })),
    subtotalCents: items.reduce((sum, item) => sum + item.unitCents * item.quantity, 0),
    shippingCents: 0,
    totalCents: items.reduce((sum, item) => sum + item.unitCents * item.quantity, 0),
  };

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start lg:gap-10" noValidate>
      <div className="order-2 space-y-6 lg:order-1">
        <section className="card p-5 sm:p-6">
          <h2 className="mb-4 text-xl font-extrabold text-ink">Where should it go?</h2>
          <AddressFields id="co" value={address} onChange={setAddress} problems={errors} countries={countries} />
        </section>

        <section className="card space-y-4 p-5 sm:p-6">
          <h2 className="text-xl font-extrabold text-ink">Anything the maker should know?</h2>
          <Field label="Note" htmlFor="co-note" hint="Optional. Colour matching, a deadline, how the part will be used.">
            <textarea id="co-note" className="field" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </Field>
          <p className="text-sm leading-relaxed text-muted">
            Order emails go to <span className="font-bold text-ink">{email}</span>. Change it in{' '}
            <Link href="/settings" className="font-bold text-brand underline">
              settings
            </Link>
            .
          </p>
        </section>

        {(problem && !problem.orderId) || errors.lines ? (
          <Alert tone="danger" title="The order was not placed">
            {problem?.message ?? errors.lines}{' '}
            {errors.lines && (
              <button type="button" onClick={() => setOpen(true)} className="cursor-pointer font-bold underline">
                Open the cart
              </button>
            )}
          </Alert>
        ) : null}
        {problem?.orderId && (
          <Alert tone="warning" title="Your order is saved, but the payment did not start">
            {problem.message} You can pay for it from the order page.
            <div className="mt-3">
              <Button href={`/orders/${problem.orderId}`} variant="secondary" size="sm">
                Go to the order
              </Button>
            </div>
          </Alert>
        )}

        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={!priced || pricing}>
          {previewPayments ? 'Place the order' : priced ? <>Pay&ensp;<Money cents={priced.totalCents} /></> : 'Pay'}
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted">
          {previewPayments
            ? 'This site is a preview: placing the order records it as paid, and no card is charged.'
            : 'Card details are taken by Stripe on its own page. This site never sees them.'}{' '}
          Nothing is printed until the maker has checked the job. See the{' '}
          <Link href="/refund-policy" className="text-brand underline">
            refund policy
          </Link>
          .
        </p>
      </div>

      <aside className="order-1 lg:order-2 lg:sticky lg:top-24">
        <Card className="space-y-4 p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-xl font-extrabold text-ink">Your order</h2>
            <button type="button" onClick={() => setOpen(true)} className="cursor-pointer text-sm font-bold text-brand underline">
              Edit cart
            </button>
          </div>
          <ul className="divide-y divide-line">
            {shown.items.map((item) => (
              <li key={item.productId + item.summary} className="flex items-baseline justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <Link href={`/shop/${item.slug}`} className="block truncate font-bold text-ink no-underline hover:text-brand">
                    {item.name}
                  </Link>
                  <p className="truncate text-xs text-muted">{item.summary}</p>
                </div>
                <span className="tabular shrink-0 text-sm font-bold text-ink">
                  {item.quantity} × <Money cents={item.unitCents} />
                </span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1.5 border-t border-line pt-3 text-sm">
            <div className="flex justify-between text-ink-soft">
              <dt>Items</dt>
              <dd className="tabular">
                <Money cents={shown.subtotalCents - setupFeeCents} />
              </dd>
            </div>
            {setupFeeCents > 0 && (
              <div className="flex justify-between text-ink-soft">
                <dt>Setup</dt>
                <dd className="tabular">
                  <Money cents={setupFeeCents} />
                </dd>
              </div>
            )}
            <div className="flex justify-between text-ink-soft">
              <dt>Shipping</dt>
              <dd className="tabular">{!priced ? '…' : priced.shippingCents === 0 ? 'Free' : <Money cents={priced.shippingCents} />}</dd>
            </div>
            <div className="flex items-baseline justify-between pt-2 text-base font-extrabold text-ink">
              <dt>Total</dt>
              <dd className="tabular text-2xl">
                <Money cents={shown.totalCents} />
              </dd>
            </div>
          </dl>
          <p className="flex items-center gap-1.5 text-xs text-muted">
            {pricing && <Spinner className="h-3.5 w-3.5" />}
            {priceProblem ? priceProblem : pricing ? 'Confirming the total…' : 'Total confirmed for the cart as it stands.'}
          </p>
          <p className="border-t border-line pt-3 text-xs leading-relaxed text-muted">
            Made to order. Ships in about {leadDays} {leadDays === 1 ? 'day' : 'days'}.{notice ? ` ${notice}` : ''}
          </p>
        </Card>
      </aside>
    </form>
  );
}
