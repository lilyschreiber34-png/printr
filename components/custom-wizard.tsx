'use client';

// Asking for something that is not on the shelf: what it is, photos of it,
// its real measurements, and a first model to start from. The request is
// only sent when everything a maker needs is there; the list beside the
// form says what is still missing as the buyer goes along.
import { Camera, Check, Circle, Ruler, ScanLine, Sparkles, Wrench, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DraftEditor } from '@/components/draft-editor';
import { TraceFromPhoto, type Photo as TracePhoto } from '@/components/trace-from-photo';
import { Alert, Button, Field, Money, Spinner } from '@/components/ui';
import { ApiError, api, upload } from '@/lib/client';
import { getTemplate, pickable, type PartTemplate } from '@/lib/cad/parts';
import type { Draft, RateCard } from '@/lib/catalog-shared';
import { COLORS, type MaterialId } from '@/lib/materials';
import { RULES_TEXT, SAFETY_USES, checkRules } from '@/lib/rules';
import { formatMm, parseLengthMm } from '@/lib/validation';

type Kind = 'fun' | 'part';
/** `shape`: start from a shape and size it. `trace`: take the outline from a photo. `describe`: no model yet. */
type Mode = 'shape' | 'trace' | 'describe';

/** The one shape that is found rather than picked (lib/trace). */
const TRACED: PartTemplate[] = [getTemplate('traced')!];

/** The least a replacement part is accepted with. */
const LEAST_PHOTOS = 3;
const MOST_PHOTOS = 12;
/** The draft is kept in the browser, so a long description survives a sign-in or a closed tab. */
const SAVED = 'printr-custom-draft';

/** Where each thing the server may ask for lives on the page. */
const STEP_OF: Record<string, string> = {
  title: 'step-tell',
  description: 'step-tell',
  use: 'step-tell',
  heat: 'step-tell',
  load: 'step-tell',
  files: 'step-photos',
  ruler: 'step-photos',
  measurements: 'step-measure',
  safety: 'step-rules',
};

/** Brings a step into view. */
function jumpTo(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ block: 'start', behavior: 'smooth' });
  target.classList.add('ring-2', 'ring-danger');
  window.setTimeout(() => target.classList.remove('ring-2', 'ring-danger'), 4000);
}

/** Reads a measurement in inches, written any of the usual ways: 1.25, 1 1/4, 1-1/4, 3/4. Gives millimetres. */
function readInches(raw: string): number | null {
  const text = raw.trim().replace(',', '.');
  const fraction = text.match(/^(\d*)\s*(\d+)\s*\/\s*(\d+)$/);
  const inches = fraction ? (Number(fraction[3]) ? Number(fraction[1] || 0) + Number(fraction[2]) / Number(fraction[3]) : NaN) : Number(text.replace('-', ' '));
  return Number.isFinite(inches) ? inches * 25.4 : null;
}

interface Photo {
  key: string;
  name: string;
  /** Set once the server has it. */
  id?: string;
  angle: string;
  progress: number;
  error?: string;
  /** A local address while it travels, then the server's thumbnail. */
  url: string;
}

interface Saved {
  type: Kind;
  mode: Mode;
  title: string;
  description: string;
  use: string;
  heat: string;
  load: string;
  measurements: string;
  size: { length: string; width: string; height: string };
  ruler: boolean;
  note: string;
  ticked: string[];
  safetyOk: boolean;
  photos: Array<{ id: string; name: string; angle: string }>;
  draft: Draft;
}

const firstOf = (kind: Kind) => pickable(kind)[0]!.id;

/** A starting point for the form. `shape` is a shape the person came from, when there is one that fits the kind. */
function fresh(type: Kind, shape?: string): Saved {
  const came = shape ? getTemplate(shape) : null;
  const start = came && !came.hidden && came.category === type && shape ? shape : firstOf(type);
  return {
    type,
    mode: 'shape',
    title: '',
    description: '',
    use: '',
    heat: '',
    load: '',
    measurements: '',
    size: { length: '', width: '', height: '' },
    ruler: false,
    note: '',
    ticked: [],
    safetyOk: false,
    photos: [],
    draft: { shape: start, params: {}, scale: 1, material: 'pla', color: 'orange', quantity: 1 },
  };
}

interface Estimate {
  perItemCents: number;
  itemsCents: number;
  shippingCents: number;
  totalCents: number;
  grams: number;
  hours: number;
  basis: 'model' | 'size';
}

export function CustomWizard({
  initialType,
  initialShape,
  rates,
  materials,
  angles,
  heatOptions,
  loadOptions,
  open,
  leadDays,
  signedIn,
}: {
  initialType: Kind;
  /** A shape the person picked on the estimate page, to start from. */
  initialShape?: string;
  rates: RateCard;
  materials: MaterialId[];
  angles: readonly string[];
  heatOptions: readonly { id: string; label: string }[];
  loadOptions: readonly { id: string; label: string }[];
  /** False while the maker has paused custom requests. */
  open: boolean;
  leadDays: number;
  signedIn: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Saved>(() => fresh(initialType, initialShape));
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [estimate, setEstimate] = useState<{ value: Estimate | null; loading: boolean; problem: string }>({ value: null, loading: false, problem: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; where?: string } | null>(null);
  const [ready, setReady] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  // Bring back what was started before, if any.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVED);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Saved>;
        if (saved.type === 'fun' || saved.type === 'part') {
          // A shape named in the link wins over the one saved from last time.
          const cameFrom = fresh(saved.type, initialShape).draft;
          setForm({ ...fresh(saved.type), ...saved, size: { ...fresh(saved.type).size, ...saved.size }, draft: { ...fresh(saved.type).draft, ...saved.draft, ...(initialShape && cameFrom.shape === initialShape ? { shape: initialShape, params: {} } : {}) } });
          setPhotos(
            (saved.photos ?? []).map((p) => ({ key: p.id, id: p.id, name: p.name, angle: p.angle, progress: 1, url: `/api/files/${p.id}?w=480` })),
          );
        }
      }
    } catch {
      /* nothing saved, or it could not be read: start clean */
    }
    setReady(true);
    // It runs once, on mounting: the shape named in the link is read here and not again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep it as it changes. Only photos the server holds are worth remembering.
  useEffect(() => {
    if (!ready) return;
    try {
      const kept = photos.flatMap((p) => (p.id ? [{ id: p.id, name: p.name, angle: p.angle }] : []));
      localStorage.setItem(SAVED, JSON.stringify({ ...form, photos: kept }));
    } catch {
      /* storage full or private mode: the request can still be sent */
    }
  }, [form, photos, ready]);

  const set = <K extends keyof Saved>(key: K, value: Saved[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError(null);
  };

  const chooseType = (type: Kind) =>
    setForm((current) => ({
      ...current,
      type,
      // A shape only makes sense among those of its own kind. The outline from a photo belongs to either.
      draft: {
        ...current.draft,
        shape:
          current.draft.shape === 'traced'
            ? 'traced'
            : current.draft.shape && getTemplate(current.draft.shape)?.category === type
              ? current.draft.shape
              : firstOf(type),
        params: current.draft.shape === 'traced' ? current.draft.params : {},
      },
    }));

  /** How the model starts. Coming to a photo, or leaving it for a shape, starts the draft again. */
  const chooseMode = (mode: Mode) =>
    setForm((current) => ({
      ...current,
      mode,
      draft:
        mode === 'trace' && current.draft.shape !== 'traced'
          ? // Its width starts from the rough length, when one was given.
            { ...current.draft, shape: 'traced', params: Number(current.size.length) > 0 ? { w: Number(current.size.length) } : {} }
          : mode !== 'trace' && current.draft.shape === 'traced'
            ? { ...current.draft, shape: firstOf(current.type), params: {} }
            : current.draft,
    }));

  // What the tracer found. Stable, so the tracer does not run again each time the form changes.
  const traced = useCallback(
    (outline: string | null) =>
      setForm((current) => {
        const rest = { ...current.draft.params };
        delete rest.outline;
        return { ...current, draft: { ...current.draft, shape: 'traced', params: outline ? { ...rest, outline } : rest } };
      }),
    [],
  );

  const part = form.type === 'part';
  const rules = checkRules(form.title, form.description, form.measurements, form.use);
  const refused = form.ticked.length > 0 || rules.blocked !== null;

  // The angle a new photo is most likely to show, going by how many there are already.
  const nextAngle = (count: number) => angles[Math.min(count, angles.length - 1)] ?? angles[0] ?? '';

  async function addPhotos(chosen: FileList | null) {
    const files = [...(chosen ?? [])].filter((file) => file.type.startsWith('image/')).slice(0, MOST_PHOTOS - photos.length);
    if (files.length === 0) return;
    setError(null);
    const start = photos.length;
    const added: Photo[] = files.map((file, index) => ({ key: `${file.name}-${file.lastModified}-${file.size}-${Math.random()}`, name: file.name, angle: nextAngle(start + index), progress: 0, url: URL.createObjectURL(file) }));
    setPhotos((current) => [...current, ...added]);
    for (const [index, file] of files.entries()) {
      const key = added[index]!.key;
      const update = (change: (photo: Photo) => Photo) => setPhotos((current) => current.map((p) => (p.key === key ? change(p) : p)));
      try {
        const uploaded = await upload(file, 'image', (fraction) => update((p) => ({ ...p, progress: fraction })));
        update((p) => ({ ...p, id: uploaded.id, progress: 1 }));
      } catch (caught) {
        update((p) => ({ ...p, error: caught instanceof ApiError ? caught.message : 'The photo could not be uploaded.' }));
      }
    }
    if (picker.current) picker.current.value = '';
  }

  function removePhoto(photo: Photo) {
    if (photo.url.startsWith('blob:')) URL.revokeObjectURL(photo.url);
    setPhotos((current) => current.filter((p) => p.key !== photo.key));
  }

  // What still has to be filled in before a maker can start.
  const uploaded = photos.filter((p) => p.id && !p.error);
  const needs: Array<{ key: string; label: string; done: boolean }> = [
    { key: 'title', label: 'A short name', done: form.title.trim().length >= 3 },
    { key: 'description', label: part ? 'What is broken and what it does' : 'A description', done: form.description.trim().length >= 15 },
    ...(part ? [{ key: 'use', label: 'What it is and what it fits into', done: form.use.trim().length >= 5 }] : []),
    ...(part ? [{ key: 'heat', label: 'The heat it has to take', done: form.heat !== '' }] : []),
    ...(part ? [{ key: 'load', label: 'The load it has to bear', done: form.load !== '' }] : []),
    ...(part ? [{ key: 'files', label: `${LEAST_PHOTOS} photos from different sides`, done: uploaded.length >= LEAST_PHOTOS }] : []),
    ...(part ? [{ key: 'ruler', label: 'A ruler in frame, confirmed', done: form.ruler }] : []),
    ...(part ? [{ key: 'measurements', label: 'The real measurements', done: form.measurements.trim().length >= 10 }] : []),
    { key: 'safety', label: 'Confirmed it is not safety-critical', done: form.safetyOk && form.ticked.length === 0 },
  ];
  const missing = needs.filter((need) => !need.done);

  // What it comes to right now, worked out on the server, a moment after each change.
  const size = { length: Number(form.size.length) || 0, width: Number(form.size.width) || 0, height: Number(form.size.height) || 0 };
  // With a photo, the draft is its outline, once one has been found; until then there is no model to price.
  const shape = form.mode === 'shape' ? form.draft.shape : form.mode === 'trace' && typeof form.draft.params.outline === 'string' ? 'traced' : null;
  const draftParams = form.mode === 'trace' ? { ...form.draft.params, scale: form.draft.scale } : form.draft.params;
  const asked = JSON.stringify({ type: form.type, shape, params: shape ? draftParams : {}, scale: form.draft.scale, material: form.draft.material, quantity: form.draft.quantity, size });
  useEffect(() => {
    const controller = new AbortController();
    setEstimate((current) => ({ ...current, loading: true, problem: '' }));
    const timer = setTimeout(() => {
      api<{ custom: { estimate: Estimate | null } }>('/api/estimate', {
        body: { custom: { type: form.type, shape, params: shape ? draftParams : {}, scale: form.draft.scale, material: form.draft.material, quantity: form.draft.quantity, size } },
        signal: controller.signal,
      })
        .then((result) => setEstimate({ value: result.custom.estimate, loading: false, problem: '' }))
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return;
          setEstimate({ value: null, loading: false, problem: caught instanceof Error ? caught.message : 'The estimate could not be worked out.' });
        });
    }, 450);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
    // The string form of the request stands in for its parts, so this runs once per change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  async function send() {
    if (missing.length > 0 || refused || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ order: { link: string } }>('/api/orders', {
        body: {
          kind: 'custom',
          type: form.type,
          title: form.title,
          description: form.description,
          use: form.use,
          heat: form.heat,
          load: form.load,
          measurements: form.measurements,
          safetyUses: form.ticked,
          safetyConfirmed: form.safetyOk,
          files: uploaded.map((p) => p.id),
          angles: uploaded.map((p) => p.angle),
          rulerConfirmed: form.ruler,
          // The overall size goes with the measurements, so the model the maker starts from is the size that was asked for.
          shape,
          params: shape ? draftParams : {},
          scale: form.draft.scale,
          material: form.draft.material,
          color: form.draft.color,
          quantity: form.draft.quantity,
          size,
          note: form.note,
        },
      });
      try {
        localStorage.removeItem(SAVED);
      } catch {
        /* nothing to clear */
      }
      router.push(`${result.order.link}?sent=1`);
      router.refresh();
    } catch (caught) {
      const field = caught instanceof ApiError ? caught.field : undefined;
      setError({ message: caught instanceof Error ? caught.message : 'Something went wrong. Try again.', where: field ? STEP_OF[field] : undefined });
      // Put the problem in front of them.
      if (field && STEP_OF[field]) jumpTo(STEP_OF[field]);
    } finally {
      setBusy(false);
    }
  }

  const templates = pickable(form.type);
  const quantity = form.draft.quantity;
  // The photos the outline can be taken from: those that are on their way up or already held. The outline is found on a larger
  // copy than the list shows.
  const traceable = useMemo<TracePhoto[]>(
    () => photos.filter((p) => !p.error).map((p) => ({ key: p.key, name: p.name, url: p.url, source: p.id ? `/api/files/${p.id}?w=1600` : undefined, angle: p.angle })),
    [photos],
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,21rem)] lg:items-start lg:gap-10">
      <div className="order-2 space-y-5 lg:order-1">
        {!open && (
          <Alert tone="warning" title="Custom requests are paused for the moment">
            The queue is full right now. You can still fill this in; it is kept on this device, and the button to send it lights up when requests open again.
          </Alert>
        )}

        <Step n={1} id="step-type" title="What do you need?">
          <div role="group" aria-label="Kind of request" className="grid gap-3 sm:grid-cols-2">
            <TypeCard icon={<Wrench className="h-6 w-6" />} label="A replacement part" text="Something broken or missing: a knob, a clip, a bracket." on={part} onClick={() => chooseType('part')} />
            <TypeCard icon={<Sparkles className="h-6 w-6" />} label="Something fun" text="A figurine, a fidget, a decoration, a gift." on={!part} onClick={() => chooseType('fun')} />
          </div>
        </Step>

        <Step n={2} id="step-tell" title="Tell us about it">
          <div className="space-y-4">
            <Field label="A short name" htmlFor="cw-title" hint="As it will show on the order.">
              <input id="cw-title" className="field" maxLength={80} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder={part ? 'Dishwasher rack clip' : 'Desk dragon'} />
            </Field>
            <Field label={part ? 'What is broken and what does it do?' : 'Describe it'} htmlFor="cw-description" hint={part ? 'What the part is, what it does, and the make and model of the thing it fits into.' : 'What it is, any details that matter, and what it is for.'}>
              <textarea id="cw-description" className="field" rows={4} maxLength={4000} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder={part ? 'The left rack stop on our dishwasher snapped off. It hooks into the side wall and stops the upper basket rolling out.' : 'A small dragon curled around a crystal, about palm sized, to sit on a monitor stand.'} />
            </Field>
            {part && (
              <>
                <Field label="Used for" htmlFor="cw-use" hint="One line: what it is and what it fits into. This decides the material.">
                  <input id="cw-use" className="field" maxLength={1000} value={form.use} onChange={(e) => set('use', e.target.value)} placeholder="The rack stop of a Bosch dishwasher; it takes the weight of the upper basket" />
                </Field>
                <ChoiceList legend="How hot does it get?" name="heat" value={form.heat} options={heatOptions} onChange={(value) => set('heat', value)} />
                <ChoiceList legend="What pushes or pulls on it?" name="load" value={form.load} options={loadOptions} onChange={(value) => set('load', value)} />
              </>
            )}
            {rules.blocked && (
              <Alert tone="danger" title="This is something the shop does not print">
                {rules.blocked.explanation}
              </Alert>
            )}
          </div>
        </Step>

        <Step n={3} id="step-photos" title={part ? 'Photos of the part' : 'Pictures (optional)'} tag={part ? 'Needed' : undefined}>
          {part && (
            <p className="mb-3 text-sm leading-relaxed text-ink-soft">
              Take at least {LEAST_PHOTOS} from different sides, in good light, with the part filling the frame. Put a ruler or tape measure next to it in at least one. Say what each photo shows.
            </p>
          )}
          {signedIn ? (
            <>
              <input ref={picker} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void addPhotos(e.target.files)} />
              {photos.length > 0 && (
                <ul className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {photos.map((photo) => (
                    <li key={photo.key} className={`relative aspect-square overflow-hidden rounded-xl bg-surface-2 ${photo.error ? 'ring-2 ring-danger' : ''}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url} alt={photo.name} className="h-full w-full object-cover" />
                      {!photo.id && !photo.error && (
                        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-carbon/60 text-xs font-bold text-paper">
                          <Spinner className="h-5 w-5" />
                          {Math.round(photo.progress * 100)}%
                        </span>
                      )}
                      {photo.error && <span className="absolute inset-x-1 bottom-1 rounded-lg bg-danger px-1.5 py-1 text-center text-[11px] font-bold leading-tight text-white">{photo.error}</span>}
                      {part && !photo.error && (
                        <select className="field absolute inset-x-1.5 bottom-1.5 h-9 py-0 pl-2 text-xs font-bold" value={photo.angle} onChange={(e) => setPhotos((current) => current.map((p) => (p.key === photo.key ? { ...p, angle: e.target.value } : p)))} aria-label="What this photo shows">
                          {angles.map((angle) => (
                            <option key={angle} value={angle}>
                              {angle}
                            </option>
                          ))}
                        </select>
                      )}
                      <button type="button" onClick={() => removePhoto(photo)} className="icon-btn absolute right-1 top-1 h-8 w-8 bg-carbon/70 text-paper hover:bg-carbon" aria-label={`Remove ${photo.name}`}>
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                  {photos.length < MOST_PHOTOS && (
                    <li>
                      <button type="button" onClick={() => picker.current?.click()} className="flex h-full min-h-24 w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-line-strong px-3 py-6 text-xs font-bold text-ink-soft transition hover:border-brand hover:text-brand">
                        <Camera className="h-6 w-6" />
                        Add {photos.length === 0 ? 'photos' : 'more'}
                      </button>
                    </li>
                  )}
                </ul>
              )}
              {photos.length === 0 && (
                <button type="button" onClick={() => picker.current?.click()} className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line-strong px-4 py-10 text-center transition hover:border-brand hover:text-brand">
                  <Camera className="h-8 w-8" />
                  <span className="text-sm font-extrabold text-ink">Add photos</span>
                  <span className="text-xs text-muted">JPG or PNG, up to {MOST_PHOTOS}. They are uploaded straight away.</span>
                </button>
              )}
              {part && photos.length > 0 && (
                <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink">
                  <input type="checkbox" checked={form.ruler} onChange={(e) => set('ruler', e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand" />
                  <span>
                    <span className="flex items-center gap-1.5 font-extrabold">
                      <Ruler className="h-4 w-4" /> A ruler or tape measure is in frame with the part
                    </span>
                    <span className="block text-muted">Without something to compare against, a photo cannot give a size.</span>
                  </span>
                </label>
              )}
            </>
          ) : (
            <div className="rounded-xl border-2 border-dashed border-line-strong px-4 py-8 text-center">
              <p className="text-sm text-ink-soft">Sign in to add photos. What you have typed so far is kept on this device.</p>
              <Button href="/login?next=/custom" variant="secondary" size="sm" className="mt-3">
                Sign in
              </Button>
            </div>
          )}
        </Step>

        <Step n={4} id="step-measure" title={form.mode === 'shape' || form.mode === 'trace' ? 'Measurements' : 'Measurements and rough size'} tag={part ? 'Needed' : 'Optional'}>
          <div className="space-y-4">
            {part && (
              <Field label="The real measurements" htmlFor="cw-measure" hint="Length × width × height in millimetres, and every hole or diameter that matters. Say which is which. Measure the part, not the gap it came from.">
                <textarea id="cw-measure" className="field font-mono text-sm" rows={4} maxLength={2000} value={form.measurements} onChange={(e) => set('measurements', e.target.value)} placeholder={'24 × 12 × 9 mm overall\nHook: 5 mm wide, 3 mm thick\nHole: 4.2 mm across'} />
              </Field>
            )}
            {(!part || form.mode === 'describe') && form.mode !== 'trace' && (
              <>
                <div className="grid grid-cols-3 gap-3">
                  {(['length', 'width', 'height'] as const).map((side) => (
                    <Field key={side} label={side === 'length' ? 'Length (mm)' : side === 'width' ? 'Width (mm)' : 'Height (mm)'} htmlFor={`cw-size-${side}`}>
                      <input id={`cw-size-${side}`} className="field tabular" type="number" inputMode="decimal" min={1} max={600} step={1} value={form.size[side]} onChange={(e) => set('size', { ...form.size, [side]: e.target.value })} placeholder="80" />
                    </Field>
                  ))}
                </div>
                <p className="text-xs text-muted">About how big it should be. This gives the estimate until there is a model.</p>
              </>
            )}
            <Converter />
          </div>
        </Step>

        <Step n={5} id="step-model" title="Start from a model" tag="Optional">
          <div role="group" aria-label="How to start" className="mb-4 flex flex-wrap gap-2">
            <ModeButton on={form.mode === 'shape'} onClick={() => chooseMode('shape')} icon={<Sparkles className="h-4 w-4" />} label="Pick a shape and size it" />
            <ModeButton on={form.mode === 'trace'} onClick={() => chooseMode('trace')} icon={<ScanLine className="h-4 w-4" />} label="Trace its outline from a photo" />
            <ModeButton on={form.mode === 'describe'} onClick={() => chooseMode('describe')} icon={<span aria-hidden="true">✎</span>} label="Describe it, no model yet" />
          </div>
          {form.mode === 'trace' ? (
            <>
              <TraceFromPhoto photos={traceable} onOutline={traced} />
              <DraftEditor
                templates={TRACED}
                draft={{ ...form.draft, shape: 'traced', params: form.draft.params }}
                onChange={(next) => setForm((current) => ({ ...current, draft: { ...current.draft, ...next } }))}
                rates={rates}
                materials={materials.length > 0 ? materials : ['pla']}
                colors={COLORS}
                scaleMin={0.2}
                scaleMax={4}
                custom
              >
                {(result) =>
                  result.mesh ? (
                    <div className="card space-y-2 bg-surface-2 p-4">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-bold text-ink-soft">Estimate, each</span>
                        <span className="tabular text-xl font-extrabold text-ink">
                          <Money cents={result.eachCents ?? 0} />
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-muted">From the outline as traced, at the width and thickness above. The maker checks it against the measurements and rebuilds what is not flat; you approve that design and its price before paying.</p>
                    </div>
                  ) : (
                    <p className="rounded-xl bg-surface-2 px-4 py-4 text-sm leading-relaxed text-ink-soft">The model appears, with its material, colour and price, as soon as an outline has been found in a photo.</p>
                  )
                }
              </DraftEditor>
            </>
          ) : form.mode === 'shape' ? (
            <DraftEditor
              templates={templates}
              draft={{ shape: form.draft.shape ?? templates[0]!.id, params: form.draft.params, scale: form.draft.scale, material: form.draft.material, color: form.draft.color, quantity: form.draft.quantity }}
              onChange={(next) => setForm((current) => ({ ...current, draft: { ...current.draft, ...next } }))}
              rates={rates}
              materials={materials.length > 0 ? materials : ['pla']}
              colors={COLORS}
              scaleMin={0.2}
              scaleMax={4}
              custom
            >
              {(result) => (
                <div className="card space-y-2 bg-surface-2 p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-sm font-bold text-ink-soft">Estimate, each</span>
                    <span className="tabular text-xl font-extrabold text-ink">
                      <Money cents={result.eachCents ?? 0} />
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-muted">This is a starting point. The maker rebuilds it properly from your photos and measurements, and you approve that design and its price before paying.</p>
                </div>
              )}
            </DraftEditor>
          ) : (
            <p className="rounded-xl bg-surface-2 px-4 py-5 text-sm leading-relaxed text-ink-soft">That is fine. The maker models it from your photos and description, and sends the design for you to approve.</p>
          )}
        </Step>

        <Step n={6} id="step-rules" title="What the shop cannot print">
          <div className="space-y-4">
            <fieldset>
              <legend className="text-sm font-bold text-ink">Tick anything this part is used for. We cannot print a part whose failure could hurt someone.</legend>
              <ul className="mt-2 space-y-2">
                {SAFETY_USES.map((use) => {
                  const ticked = form.ticked.includes(use.id);
                  return (
                    <li key={use.id}>
                      <label className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed transition ${ticked ? 'border-danger bg-danger-soft text-ink' : 'border-line-strong text-ink-soft hover:border-ink-soft'}`}>
                        <input type="checkbox" checked={ticked} onChange={(e) => set('ticked', e.target.checked ? [...form.ticked, use.id] : form.ticked.filter((id) => id !== use.id))} className="mt-1 h-4 w-4 shrink-0 accent-brand" />
                        {use.label}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
            {form.ticked.length > 0 && (
              <Alert tone="danger" title="This cannot be printed here">
                A printed part is not reliable enough for that. Look for a part made for the purpose, or ask a machinist or the original maker. If you think this is a mistake, say so in the messages on another order and it will be talked through.
              </Alert>
            )}
            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink">
              <input type="checkbox" checked={form.safetyOk} onChange={(e) => set('safetyOk', e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-brand" />
              <span>
                <span className="font-extrabold">None of these apply, and nobody could be hurt if this part broke.</span>
                <span className="block text-muted">Also: no weapons or weapon parts, and no copyrighted characters without permission.</span>
              </span>
            </label>
            <dl className="space-y-2.5">
              {['Strength', 'Heat', 'Moving fits'].map((name) => {
                const line = RULES_TEXT.fit.find(([label]) => label === name);
                return line ? (
                  <div key={name} className="text-sm leading-relaxed">
                    <dt className="font-extrabold text-ink">
                      {name} <span className="font-normal text-muted">· how it is limited</span>
                    </dt>
                    <dd className="text-ink-soft">{line[1]}</dd>
                  </div>
                ) : null;
              })}
            </dl>
            <div className="flex flex-wrap gap-x-5 text-sm font-bold">
              <Link href="/rules" className="py-1.5 text-brand underline">
                All fit and strength limits
              </Link>
              <Link href="/refund-policy" className="py-1.5 text-brand underline">
                Refund policy
              </Link>
            </div>
            <p className="text-sm leading-relaxed text-muted">Full refund any time before printing starts. If it does not fit, tell the maker: a reprint or a refund follows.</p>
          </div>
        </Step>
      </div>

      <aside className="order-1 lg:sticky lg:top-24 lg:order-2" aria-label="Your request">
        <div className="card space-y-4 p-5">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-muted">{part ? 'Replacement part' : 'Something fun'}</p>
            <h2 className="mt-0.5 text-xl font-extrabold text-ink">{form.title.trim() || 'Your request'}</h2>
          </div>
          <div className="rounded-xl bg-surface-2 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">Instant estimate</p>
            {estimate.value ? (
              <>
                <p className="tabular mt-0.5 text-3xl font-extrabold text-ink">
                  <Money cents={estimate.value.totalCents} />
                </p>
                <dl className="mt-2 space-y-1 text-xs text-ink-soft">
                  <div className="flex justify-between">
                    <dt>
                      {quantity} × <Money cents={estimate.value.perItemCents} />
                    </dt>
                    <dd className="tabular">
                      <Money cents={estimate.value.perItemCents * quantity} />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Design, review and setup</dt>
                    <dd className="tabular">
                      <Money cents={estimate.value.itemsCents - estimate.value.perItemCents * quantity} />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Shipping</dt>
                    <dd className="tabular">{estimate.value.shippingCents === 0 ? 'Free' : <Money cents={estimate.value.shippingCents} />}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-xs leading-relaxed text-muted">
                  {estimate.value.basis === 'model' ? `About ${Math.round(estimate.value.grams)} g of material and ${Math.round(estimate.value.hours * 10) / 10} h of printing, each.` : 'From the rough size; a third of it is assumed to be solid.'}
                </p>
              </>
            ) : (
              <p className="mt-1 flex items-center gap-2 text-sm leading-relaxed text-ink-soft">
                {estimate.loading && <Spinner className="h-3.5 w-3.5" />}
                {estimate.problem ||
                  (form.mode === 'trace'
                    ? 'The price appears as soon as the outline of the part has been found in a photo.'
                    : form.mode === 'shape'
                      ? 'Pick a shape to see a price.'
                      : 'Give a rough size to see a price.')}
              </p>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted">The maker confirms the final price with your design. You approve that before anything is charged.</p>

          <div>
            <p className="text-sm font-extrabold text-ink">{missing.length === 0 ? 'Everything is here.' : `${missing.length} thing${missing.length === 1 ? '' : 's'} still needed`}</p>
            {missing.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {missing.map((need) => (
                  <li key={need.key}>
                    <button
                      type="button"
                      className="flex cursor-pointer items-center gap-2 py-1.5 text-left text-sm text-ink-soft hover:text-brand"
                      onClick={() => jumpTo(STEP_OF[need.key] ?? 'step-type')}
                    >
                      <Circle className="h-3.5 w-3.5 shrink-0 text-muted" />
                      {need.label}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 flex items-center gap-1.5 text-sm font-bold text-ok">
                <Check className="h-4 w-4" /> A maker can start on this.
              </p>
            )}
          </div>

          {error && !error.where && (
            <Alert tone="danger" title="The request was not sent">
              {error.message}
            </Alert>
          )}
          {form.ticked.length > 0 && (
            <Alert tone="danger" title="This cannot be sent">
              A safety-critical use is ticked below. The shop does not print a part whose failure could hurt someone.
            </Alert>
          )}
          {rules.blocked && (
            <Alert tone="danger" title="This cannot be sent">
              {rules.blocked.explanation}
            </Alert>
          )}

          {signedIn ? (
            <Button size="lg" className="w-full" loading={busy} disabled={missing.length > 0 || refused || !open} onClick={() => void send()}>
              Send this request
            </Button>
          ) : (
            <Button size="lg" className="w-full" href="/login?next=/custom" disabled={missing.length > 0 || refused || !open}>
              Sign in to send it
            </Button>
          )}
          <p className="text-center text-xs leading-relaxed text-muted">Nothing is charged now. A maker looks at it within about {leadDays} {leadDays === 1 ? 'day' : 'days'} and sends the design and price.</p>
        </div>
      </aside>
    </div>
  );
}

function Step({ n, id, title, tag, children }: { n: number; id: string; title: string; tag?: string; children: ReactNode }) {
  return (
    <section id={id} className="card scroll-mt-24 p-5 sm:p-6" aria-labelledby={`${id}-title`}>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-extrabold text-brand" aria-hidden="true">
          {n}
        </span>
        <h2 id={`${id}-title`} className="text-xl font-extrabold text-ink">
          {title}
        </h2>
        {tag && <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${tag === 'Needed' ? 'bg-warn-soft text-warn' : 'bg-bg-soft text-muted'}`}>{tag}</span>}
      </div>
      {children}
    </section>
  );
}

function TypeCard({ icon, label, text, on, onClick }: { icon: ReactNode; label: string; text: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-left transition ${on ? 'border-brand bg-brand-soft ring-2 ring-brand/30' : 'border-line-strong hover:border-ink-soft'}`}>
      <span className={`mt-0.5 ${on ? 'text-brand' : 'text-ink-soft'}`} aria-hidden="true">
        {icon}
      </span>
      <span>
        <span className="block font-extrabold text-ink">{label}</span>
        <span className="block text-sm leading-relaxed text-ink-soft">{text}</span>
      </span>
    </button>
  );
}

function ModeButton({ on, onClick, icon, label }: { on: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={`inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-bold transition ${on ? 'border-carbon bg-carbon text-paper' : 'border-line-strong text-ink-soft hover:border-ink-soft'}`}>
      {icon}
      {label}
    </button>
  );
}

/** A question with a handful of answers, one to choose. */
function ChoiceList({ legend, name, value, options, onChange }: { legend: string; name: string; value: string; options: readonly { id: string; label: string }[]; onChange: (id: string) => void }) {
  return (
    <fieldset>
      <legend className="text-sm font-bold text-ink">{legend}</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {options.map((option) => (
          <label key={option.id} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm leading-snug transition ${value === option.id ? 'border-brand bg-brand-soft text-ink' : 'border-line-strong text-ink-soft hover:border-ink-soft'}`}>
            <input type="radio" name={name} value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} className="h-4 w-4 shrink-0 accent-brand" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Inches to millimetres and back, for anyone measuring with a tape that only shows one of them. */
function Converter() {
  const [raw, setRaw] = useState('');
  const [unit, setUnit] = useState<'mm' | 'cm' | 'in'>('in');
  const typed = raw.trim() === '' ? null : unit === 'in' ? readInches(raw) : parseLengthMm(raw, unit);
  const mm = typed != null && typed > 0 ? Math.round(typed * 1000) / 1000 : null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 px-3.5 py-2.5 text-sm">
      <span className="font-bold text-ink-soft">Convert</span>
      <input aria-label="Measurement to convert" className="field h-10 w-28 px-3 py-0 tabular" type="text" inputMode="decimal" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="1 1/4" />
      <select aria-label="Unit" className="field h-10 w-24 px-3 py-0" value={unit} onChange={(e) => setUnit(e.target.value as 'mm' | 'cm' | 'in')}>
        <option value="in">inches</option>
        <option value="mm">mm</option>
        <option value="cm">cm</option>
      </select>
      <span className="tabular font-bold text-ink" aria-live="polite">
        {mm != null && mm > 0 ? (unit === 'mm' ? `${formatMm(mm, 'in', 3)} in · ${formatMm(mm, 'cm', 2)} cm` : `${formatMm(mm, 'mm', 2)} mm`) : ''}
      </span>
    </div>
  );
}
