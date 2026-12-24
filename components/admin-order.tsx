'use client';

// What the maker does to an order from its page: start on the design, fix
// the model and send the price, move the status, ship it, refund it, cancel it.
import { Printer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { DraftEditor } from '@/components/draft-editor';
import { Alert, Button, Field } from '@/components/ui';
import { ApiError, api, money, upload, type UploadedFile } from '@/lib/client';
import { getTemplate, pickable } from '@/lib/cad/parts';
import type { Draft, RateCard } from '@/lib/catalog-shared';
import { COLORS, type MaterialId } from '@/lib/materials';
import { moveProblem, NEXT, STATUS_LABEL, type OrderStatus } from '@/lib/order-flow';
import { CARRIERS } from '@/lib/shipping';

interface Problem {
  message: string;
  field?: string;
}

/** Asks the server to change this order, and keeps its reason when it refuses. The page is then drawn again. */
function useOrderAction(orderId: string, report?: (said: string) => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState('');

  async function run(said: string, action: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    setDone('');
    try {
      await api(`/api/orders/${orderId}/${action}`, { body });
      setDone(said);
      report?.(said);
      // The page is drawn again on the server with what changed.
      router.refresh();
      return true;
    } catch (caught) {
      setProblem({ message: caught instanceof Error ? caught.message : 'Something went wrong. Try again.', field: caught instanceof ApiError ? caught.field : undefined });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, problem, done, run };
}

function Outcome({ problem, done }: { problem: Problem | null; done: string }) {
  if (problem) {
    return (
      <Alert tone="danger" className="mt-3">
        {problem.message}
      </Alert>
    );
  }
  return done ? (
    <p className="mt-3 text-sm font-bold text-ok" role="status">
      {done}
    </p>
  ) : null;
}

/** The first move on a new request: say it is being worked on. */
export function StartButton({ orderId }: { orderId: string }) {
  const { busy, problem, done, run } = useOrderAction(orderId);
  return (
    <div>
      <Button loading={busy} onClick={() => void run('The buyer is told you have started.', 'start', {})}>
        Start on this design
      </Button>
      <Outcome problem={problem} done={done} />
    </div>
  );
}

/** A titled box in the maker's work column. `icon` is a name, not a component: a server page may only pass plain values here. */
export function Work({ title, children, needed = false, icon }: { title: string; children: ReactNode; needed?: boolean; icon?: 'printer' }) {
  const Icon = icon === 'printer' ? Printer : null;
  return (
    <section className={`card p-5 ${needed ? 'border-brand/50 ring-1 ring-brand/40' : ''}`}>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-ink">
        {Icon && <Icon className="h-5 w-5 shrink-0 text-brand" aria-hidden="true" />}
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The price box: the maker's figure for the design and the printing, without shipping. */
function PriceBox({ id, value, onChange, error }: { id: string; value: string; onChange: (value: string) => void; error?: string | null }) {
  return (
    <Field label="Your price for the design and the printing" htmlFor={id} hint="Shipping is worked out from it and shown to the buyer on top." error={error ?? null}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-muted" aria-hidden="true">
          $
        </span>
        <input id={id} className="field pl-8 tabular" inputMode="decimal" value={value} onChange={(event) => onChange(event.target.value)} />
      </div>
    </Field>
  );
}

interface ModelFile {
  name: string;
  size: number;
  progress: number;
  uploaded?: UploadedFile;
  error?: string;
}

interface RequestDraft {
  type: 'fun' | 'part';
  shape: string | null;
  params: Record<string, unknown>;
  scale: number;
  material: MaterialId;
  color: string;
  quantity: number;
}

/**
 * The quote panel and the report of what it last sent. The panel starts again
 * whenever a design is quoted, so the report is kept out here, where it lasts.
 */
export function QuoteArea({
  quotedId,
  orderId,
  request,
  rates,
  materials,
  suggestedCents,
  canQuote,
  totalCents,
}: {
  /** The design the price was last given for, when there is one. */
  quotedId: string | null | undefined;
  orderId: string;
  request: RequestDraft;
  rates: RateCard;
  materials: MaterialId[];
  suggestedCents: number;
  /** False once the buyer has a price and has not answered yet. */
  canQuote: boolean;
  /** The price the buyer has, shown when they are sitting on one. */
  totalCents: number;
}) {
  const [done, setDone] = useState('');
  return (
    <div className="space-y-4">
      {!canQuote && (
        <p className="text-sm leading-relaxed text-ink-soft">
          The buyer has a price of {money(totalCents)} and a design to approve. If they asked for a change, send a new design and price here.
        </p>
      )}
      {/* A new design starts the panel again, so the editor opens on that version. */}
      <QuotePanel key={quotedId ?? 'first'} orderId={orderId} request={request} rates={rates} materials={materials} suggestedCents={suggestedCents} canQuote={canQuote} report={setDone} />
      <Outcome problem={null} done={done} />
    </div>
  );
}

/**
 * The design and the price, sent together for the buyer to approve. The model
 * can be the buyer's draft adjusted, any shape, or a file of the maker's own.
 */
export function QuotePanel({
  orderId,
  request,
  rates,
  materials,
  suggestedCents,
  canQuote,
  report,
}: {
  orderId: string;
  request: RequestDraft;
  rates: RateCard;
  materials: MaterialId[];
  /** What the buyer has seen so far, to start the price box from. */
  suggestedCents: number;
  /** False once the buyer has this price and has not answered yet. */
  canQuote: boolean;
  /** Told what was sent, so the news outlives this panel. */
  report: (said: string) => void;
}) {
  const { busy, problem, run } = useOrderAction(orderId, report);
  // The shapes to pick from, and the outline traced from the buyer's photo when that is what they started from.
  const templates = [...pickable(request.type), ...(request.shape === 'traced' ? [getTemplate('traced')!] : [])];
  const [way, setWay] = useState<'shape' | 'file'>('shape');
  const [draft, setDraft] = useState<Draft>({
    shape: request.shape && templates.some((t) => t.id === request.shape) ? request.shape : templates[0]!.id,
    params: (request.params ?? {}) as Draft['params'],
    scale: request.scale || 1,
    material: request.material,
    color: request.color,
    quantity: request.quantity || 1,
  });
  const [price, setPrice] = useState((suggestedCents / 100).toFixed(2));
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<ModelFile[]>([]);
  const picker = useRef<HTMLInputElement>(null);

  const cents = Math.round(Number(price.replace(/[^0-9.]/g, '')) * 100);
  const priceOk = Number.isFinite(cents) && cents >= 100 && cents <= 2_000_000;
  const ready = priceOk && (way === 'shape' || files.some((f) => f.uploaded));

  async function attach(chosen: FileList | null) {
    const picked = [...(chosen ?? [])].filter((file) => /\.(stl|3mf|step|stp|obj)$/i.test(file.name)).slice(0, 4 - files.length);
    if (picked.length === 0) return;
    setFiles((current) => [...current, ...picked.map((file) => ({ name: file.name, size: file.size, progress: 0 }))]);
    for (const file of picked) {
      const update = (change: (item: ModelFile) => ModelFile) => setFiles((current) => current.map((item) => (item.name === file.name && item.size === file.size ? change(item) : item)));
      try {
        const uploaded = await upload(file, 'model', (fraction) => update((item) => ({ ...item, progress: fraction })));
        update((item) => ({ ...item, uploaded, progress: 1 }));
      } catch (caught) {
        update((item) => ({ ...item, error: caught instanceof Error ? caught.message : 'The file could not be uploaded.' }));
      }
    }
    if (picker.current) picker.current.value = '';
  }

  async function send() {
    if (!ready || busy) return;
    const design =
      way === 'shape'
        ? // The overall size travels with the measurements, so what is approved is what is printed.
          { shape: draft.shape, params: { ...draft.params, scale: draft.scale } }
        : { uploads: files.flatMap((f) => (f.uploaded ? [{ fileId: f.uploaded.id, name: f.uploaded.name, size: f.uploaded.size }] : [])) };
    await run('Design and price sent. The buyer has been told.', 'quote', { itemsCents: cents, note, design, material: draft.material, color: draft.color });
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Where the model comes from" className="flex flex-wrap gap-2">
        {(
          [
            ['shape', 'Adjust a shape'],
            ['file', 'Upload a model'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setWay(id)} aria-pressed={way === id} className={`inline-flex h-11 cursor-pointer items-center rounded-xl border px-4 text-sm font-bold transition ${way === id ? 'border-carbon bg-carbon text-paper' : 'border-line-strong text-ink-soft hover:border-ink-soft'}`}>
            {label}
          </button>
        ))}
      </div>

      {way === 'shape' ? (
        <DraftEditor
          templates={templates}
          draft={draft}
          onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
          rates={rates}
          materials={materials.length > 0 ? materials : ['pla']}
          colors={COLORS}
          scaleMin={0.2}
          scaleMax={4}
          custom
        >
          {() => (
            <div className="space-y-3">
              <PriceBox id="quote-price" value={price} onChange={setPrice} error={problem?.field === 'itemsCents' ? problem.message : null} />
              <p className="text-xs text-muted">
                The buyer&apos;s estimate was {money(suggestedCents)}. Changing the material or colour here changes it for them; say why in the note.
              </p>
            </div>
          )}
        </DraftEditor>
      ) : (
        <div className="space-y-3 rounded-xl border border-line bg-surface-2 p-4">
          <p className="text-sm leading-relaxed text-ink-soft">STL, 3MF, STEP or OBJ, up to four files. The STL or 3MF is what the buyer turns in 3D and what is printed; a STEP is kept as the editable original.</p>
          <input ref={picker} type="file" accept=".stl,.3mf,.step,.stp,.obj" multiple className="hidden" onChange={(event) => void attach(event.target.files)} />
          <Button variant="secondary" size="sm" onClick={() => picker.current?.click()}>
            Choose a file
          </Button>
          {files.length > 0 && (
            <ul className="space-y-1.5 text-sm">
              {files.map((file) => (
                <li key={file.name + file.size} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-bold text-ink">{file.name}</span>
                  {file.error ? (
                    <span className="text-right text-xs font-semibold text-danger">{file.error}</span>
                  ) : file.uploaded ? (
                    <span className="text-xs font-bold text-ok">uploaded ✓</span>
                  ) : (
                    <span className="tabular text-xs text-muted">{Math.round(file.progress * 100)}%</span>
                  )}
                  <button type="button" className="cursor-pointer text-xs font-bold text-muted hover:text-danger" onClick={() => setFiles((current) => current.filter((f) => f !== file))}>
                    remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <PriceBox id="quote-price-file" value={price} onChange={setPrice} error={problem?.field === 'itemsCents' ? problem.message : null} />
        </div>
      )}

      <Field label="A note for the buyer" htmlFor="quote-note" hint="What you changed, why the material is different, anything to check before approving.">
        <textarea id="quote-note" className="field" rows={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Made the hook 0.4 mm longer so it clips in. Switched to PETG because of the heat." />
      </Field>
      {!canQuote && <Alert tone="info">The buyer already has a price for this order and has not answered yet. Sending another one replaces it and tells them again.</Alert>}
      <Button size="lg" className="w-full" loading={busy} disabled={!ready} onClick={() => void send()}>
        Send the design and price
      </Button>
      <Outcome problem={problem && problem.field !== 'itemsCents' ? problem : null} done="" />
    </div>
  );
}

/** Moving the order along by hand: status, shipping, refund, cancelling. */
export function StatusPanel({
  orderId,
  status,
  paid,
  totalCents,
  refunded,
  carrier,
  trackingNumber,
}: {
  orderId: string;
  status: OrderStatus;
  paid: boolean;
  totalCents: number;
  refunded: number;
  carrier: string | null;
  trackingNumber: string | null;
}) {
  const { busy, problem, done, run } = useOrderAction(orderId);
  const [to, setTo] = useState('');
  const [moveReason, setMoveReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [shipCarrier, setShipCarrier] = useState(carrier ?? 'usps');
  const [number, setNumber] = useState(trackingNumber ?? '');
  const [url, setUrl] = useState('');
  const [amount, setAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  // Shipping has its own form (it needs the tracking number); cancelling has its own too.
  const options = NEXT[status].filter((next) => next !== 'shipped' && next !== 'cancelled');
  const whyNot = to ? moveProblem(status, to as OrderStatus, paid) : null;
  const left = Math.max(0, totalCents - refunded);
  const refundCents = amount.trim() === '' ? left : Math.round(Number(amount.replace(/[^0-9.]/g, '')) * 100);

  async function move() {
    if (!to || whyNot) return;
    if (await run(`Moved to ${STATUS_LABEL[to as OrderStatus]}. The buyer has been told.`, 'status', { status: to, reason: moveReason })) {
      setTo('');
      setMoveReason('');
    }
  }

  return (
    <div className="space-y-5">
      {status !== 'cancelled' && (
        <div>
          <h3 className="text-sm font-extrabold text-ink">Move to another status</h3>
          <div className="mt-2 flex flex-wrap items-start gap-2">
            <select className="field h-12 w-full max-w-60 py-0" value={to} onChange={(event) => setTo(event.target.value)} aria-label="New status">
              <option value="">Choose…</option>
              {options.map((next) => (
                <option key={next} value={next}>
                  {STATUS_LABEL[next]}
                </option>
              ))}
            </select>
            <Button className="shrink-0" loading={busy} disabled={!to || !!whyNot} onClick={() => void move()}>
              Move
            </Button>
          </div>
          {to && (
            <div className="mt-2 space-y-2">
              <input className="field" placeholder="Why (shown to the buyer)" maxLength={500} value={moveReason} onChange={(event) => setMoveReason(event.target.value)} aria-label="Reason for the change" />
              {whyNot && <p className="text-sm font-semibold text-warn">{whyNot}</p>}
            </div>
          )}
        </div>
      )}

      {['queued', 'printing', 'quality_check', 'shipped'].includes(status) && (
        <form
          className="space-y-2 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run('Marked shipped. The buyer has the tracking number.', 'ship', { carrier: shipCarrier, number, url });
          }}
        >
          <h3 className="text-sm font-extrabold text-ink">{status === 'shipped' ? 'Tracking' : 'Mark shipped'}</h3>
          <div className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
            <select className="field h-12 py-0" value={shipCarrier} onChange={(event) => setShipCarrier(event.target.value)} aria-label="Carrier">
              {CARRIERS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <input className="field" placeholder="Tracking number" maxLength={60} value={number} onChange={(event) => setNumber(event.target.value)} aria-label="Tracking number" />
          </div>
          <input className="field" placeholder="Tracking link, if the carrier is not listed (optional)" maxLength={500} value={url} onChange={(event) => setUrl(event.target.value)} aria-label="Tracking link" />
          <Button type="submit" variant="dark" loading={busy}>
            {status === 'shipped' ? 'Update tracking' : 'Mark shipped'}
          </Button>
        </form>
      )}

      {status === 'shipped' && (
        <div className="border-t border-line pt-4">
          <Button variant="secondary" loading={busy} onClick={() => void run('Marked delivered.', 'received', {})}>
            Mark delivered
          </Button>
        </div>
      )}

      {paid && (
        <form
          className="space-y-2 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              if (await run(`Refunded ${money(refundCents)}. It is on its way back to the buyer.`, 'refund', { amountCents: refundCents, reason: refundReason })) setRefundReason('');
            })();
          }}
        >
          <h3 className="text-sm font-extrabold text-ink">Refund</h3>
          <p className="text-xs text-muted">
            Up to {money(left)} is left to return{refunded > 0 ? ` (${money(refunded)} already back)` : ''}.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-36">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-muted" aria-hidden="true">
                $
              </span>
              <input className="field pl-8 tabular" inputMode="decimal" value={amount} placeholder={(left / 100).toFixed(2)} onChange={(event) => setAmount(event.target.value)} aria-label="Amount to refund" />
            </div>
            <Button type="submit" variant="danger" loading={busy} disabled={left === 0 || !(refundCents > 0 && refundCents <= left)}>
              Refund
            </Button>
          </div>
          <input className="field" placeholder="Why (shown to the buyer)" maxLength={500} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} aria-label="Reason for the refund" />
        </form>
      )}

      {status !== 'cancelled' && (
        <form
          className="space-y-2 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void run('Cancelled. The buyer has been told.', 'cancel', { reason: cancelReason });
          }}
        >
          <h3 className="text-sm font-extrabold text-ink">Cancel this order</h3>
          <p className="text-xs text-muted">{paid ? 'Whatever was paid is returned to the buyer.' : 'Nothing has been charged.'}</p>
          <input className="field" placeholder="Why (shown to the buyer)" maxLength={500} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} aria-label="Reason for cancelling" />
          <Button type="submit" variant="danger" loading={busy}>
            Cancel order
          </Button>
        </form>
      )}

      <Outcome problem={problem} done={done} />
    </div>
  );
}
