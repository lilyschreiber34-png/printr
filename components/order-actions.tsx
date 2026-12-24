'use client';

// The buttons that change an order from the buyer's side: paying, approving
// the design, cancelling, saying it arrived. Each one asks the server and
// then has the page drawn again with what came back.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AddressFields, addressProblems, EMPTY_ADDRESS, type Address } from '@/components/address-fields';
import { Alert, Button } from '@/components/ui';
import { ApiError, api } from '@/lib/client';

type Problem = { message: string; field?: string } | null;

/** Asks for something to be done, and keeps the server's reason when it refuses. */
function useOrderAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem>(null);

  /** True when it was done. False, with the reason kept, when the server said no. */
  async function run(path: string, body: unknown = {}): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    try {
      await api(path, { body });
      return true;
    } catch (caught) {
      setProblem({ message: caught instanceof Error ? caught.message : 'Something went wrong. Try again.', field: caught instanceof ApiError ? caught.field : undefined });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** The page is drawn again on the server, so what changed is what is shown. */
  const refresh = () => router.refresh();
  return { busy, problem, setProblem, run, refresh, router };
}

const reason = (caught: unknown, fallback: string) => (caught instanceof Error ? caught.message : fallback);

/** The one way a payment is started, so every "Pay" behaves the same. */
async function payFor(orderId: string): Promise<'recorded' | 'card page'> {
  const result = await api<{ demo?: boolean; url?: string }>(`/api/orders/${orderId}/pay`, { body: {} });
  // Stripe hosts the card form itself; the browser is sent there and comes back to the order.
  if (result.url) {
    window.location.assign(result.url);
    return 'card page';
  }
  return 'recorded';
}

/** Takes the money for an order that is waiting to be paid. */
export function PayButton({ orderId, label = 'Pay now', size = 'lg', className = '' }: { orderId: string; label?: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const { busy, problem, setProblem, refresh, router } = useOrderAction();
  return (
    <div className={className}>
      <Button
        size={size}
        loading={busy}
        onClick={async () => {
          try {
            if ((await payFor(orderId)) === 'recorded') {
              router.push(`/orders/${orderId}?paid=1`);
              refresh();
            }
          } catch (caught) {
            const field = caught instanceof ApiError ? caught.field : undefined;
            setProblem({ message: field === 'approve' ? 'Approve the design and the price first.' : reason(caught, 'The payment could not be started.'), field });
          }
        }}
      >
        {label}
      </Button>
      {problem && <ProblemAlert problem={problem} />}
    </div>
  );
}

/** The buyer accepts the design and the price, then goes straight on to paying. */
export function ApproveButton({ orderId, designId, label, className = '' }: { orderId: string; designId: string | null; label: string; className?: string }) {
  const { busy, problem, setProblem, run, refresh, router } = useOrderAction();
  return (
    <div className={className}>
      <Button
        size="lg"
        className="w-full"
        loading={busy}
        onClick={async () => {
          // The server checks this is the version the price was given for.
          if (!(await run(`/api/orders/${orderId}/approve`, { designId }))) return;
          await continueToPayment(orderId, router, setProblem);
          refresh();
        }}
      >
        {label}
      </Button>
      {problem && <ProblemAlert problem={problem} />}
    </div>
  );
}

async function continueToPayment(orderId: string, router: ReturnType<typeof useRouter>, setProblem: (problem: Problem) => void) {
  try {
    if ((await payFor(orderId)) === 'recorded') router.push(`/orders/${orderId}?paid=1`);
  } catch (caught) {
    // Approved all the same: the page then offers "Pay" on its own.
    setProblem({ message: reason(caught, 'The payment could not be started.'), field: caught instanceof ApiError ? caught.field : undefined });
  }
}

function ProblemAlert({ problem }: { problem: Exclude<Problem, null> }) {
  return (
    <Alert tone="danger" className="mt-3">
      {problem.message}
    </Alert>
  );
}

/**
 * The address, then payment, in one go. A custom request has no address
 * until the buyer approves the design, so this is where they give it.
 * `designId` also approves that design first; leave it out to only pay.
 */
export function PayWithAddress({ orderId, designId, label, name, countries }: { orderId: string; designId?: string | null; label: string; name: string; countries: [string, string][] }) {
  const { busy, problem, setProblem, run, refresh, router } = useOrderAction();
  const [address, setAddress] = useState<Address>({ ...EMPTY_ADDRESS, name });
  const [gaps, setGaps] = useState<Record<string, string>>({});

  async function go() {
    const missing = addressProblems(address);
    setGaps(missing);
    if (Object.keys(missing).length > 0) return;
    if (!(await run(`/api/orders/${orderId}/address`, { shipTo: address }))) return;
    if (designId !== undefined && !(await run(`/api/orders/${orderId}/approve`, { designId }))) return;
    await continueToPayment(orderId, router, setProblem);
    refresh();
  }

  // The server's word on the address goes under the field it is about.
  const gapsShown = problem?.field && problem.field in address ? { ...gaps, [problem.field]: problem.message } : gaps;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-3 text-base font-extrabold text-ink">Where should it go?</h3>
        <AddressFields id="pay" value={address} onChange={setAddress} problems={gapsShown} countries={countries} />
      </div>
      <Button size="lg" className="w-full" loading={busy} onClick={() => void go()}>
        {label}
      </Button>
      {problem && !(problem.field && problem.field in address) && <ProblemAlert problem={problem} />}
    </div>
  );
}

/** Cancels an order before anything has printed. Asks first, so it is not done by accident. */
export function CancelButton({ orderId, note, className = '' }: { orderId: string; note: string; className?: string }) {
  const { busy, problem, run, refresh } = useOrderAction();
  const [open, setOpen] = useState(false);
  const [reasonText, setReason] = useState('');
  if (!open) {
    return (
      <div className={className}>
        <Button variant="secondary" onClick={() => setOpen(true)}>
          Cancel order
        </Button>
      </div>
    );
  }
  return (
    <div className={`card space-y-3 border-danger/30 p-4 ${className}`}>
      <p className="text-sm font-bold text-ink">Cancel this order?</p>
      <p className="text-sm leading-relaxed text-ink-soft">{note}</p>
      <textarea className="field" rows={2} maxLength={500} placeholder="Why? Optional, but it helps." value={reasonText} onChange={(event) => setReason(event.target.value)} aria-label="Reason for cancelling" />
      {problem && <ProblemAlert problem={problem} />}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" loading={busy} onClick={async () => (await run(`/api/orders/${orderId}/cancel`, { reason: reasonText })) && refresh()}>
          Yes, cancel it
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Keep the order
        </Button>
      </div>
    </div>
  );
}

/** "I got it": the buyer confirms the parcel arrived. */
export function ReceivedButton({ orderId, className = '' }: { orderId: string; className?: string }) {
  const { busy, problem, run, refresh } = useOrderAction();
  return (
    <div className={className}>
      <Button loading={busy} onClick={async () => (await run(`/api/orders/${orderId}/received`)) && refresh()}>
        I got it
      </Button>
      {problem && <ProblemAlert problem={problem} />}
    </div>
  );
}

/** A note for the maker on an order already placed, such as "leave it with the neighbour". */
export function NoteEditor({ orderId, initial }: { orderId: string; initial: string }) {
  const { busy, problem, run, refresh } = useOrderAction();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState(initial);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer py-2.5 text-sm font-bold text-brand underline">
        {initial ? 'Change the note' : 'Add a note for the maker'}
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        void (async () => {
          if (!(await run(`/api/orders/${orderId}/note`, { note }))) return;
          setOpen(false);
          refresh();
        })();
      }}
    >
      <textarea className="field" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} aria-label="Note for the maker" placeholder="Leave it with the neighbour, ring twice…" />
      {problem && <ProblemAlert problem={problem} />}
      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={busy}>
          Save note
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Never mind
        </Button>
      </div>
    </form>
  );
}

/**
 * Asks every few seconds whether the order has changed (the maker has quoted
 * it, shipped it, and so on) and has the page drawn again when it has.
 * Nothing is asked while the tab is in the background or the order is finished.
 */
export function OrderRefresher({ orderId, updatedAt, active }: { orderId: string; updatedAt: string; active: boolean }) {
  const router = useRouter();
  // What the page was drawn from. Kept current after each drawing, without starting the timer again.
  const seen = useRef(orderId + updatedAt);
  useEffect(() => {
    seen.current = orderId + updatedAt;
  }, [orderId, updatedAt]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const result = await api<{ order?: { updatedAt?: string } }>(`/api/orders/${orderId}`);
          if (!stopped && result.order && orderId + (result.order.updatedAt ?? '') !== seen.current) router.refresh();
        } catch {
          /* the order page itself says when something is wrong; asking again stays quiet */
        }
      }
      if (!stopped) timer = setTimeout(tick, 8000);
    };
    timer = setTimeout(tick, 8000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [orderId, active, router]);

  return null;
}
