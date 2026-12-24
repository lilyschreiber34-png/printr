'use client';

// The shop's prices, materials and switches, all in one form.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field } from '@/components/ui';
import { ApiError, api } from '@/lib/client';
import { MATERIALS, MATERIAL_ORDER } from '@/lib/materials';

interface Settings {
  pricing: { machineHourCents: number; setupFeeCents: number; designFeeCents: number; minItemCents: number; shippingFlatCents: number; shippingFreeOverCents: number | null; validDays: number };
  materials: { id: string; enabled: boolean; pricePerGramCents: number }[];
  leadDays: number;
  notice: string;
  showCameraToBuyers: boolean;
  customRequestsOpen: boolean;
}

/** A money box shows dollars and stores cents. Empty means zero. */
const toCents = (text: string): number => Math.round(Number(text.replace(/[^0-9.]/g, '')) * 100) || 0;
const toDollars = (cents: number | null): string => (cents == null ? '' : (cents / 100).toFixed(2));

function MoneyBox({ id, label, value, onChange, hint, step = '0.01' }: { id: string; label: string; value: string; onChange: (value: string) => void; hint?: string; step?: string }) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-muted" aria-hidden="true">
          $
        </span>
        <input id={id} className="field pl-8 tabular" type="number" inputMode="decimal" min={0} step={step} value={value} onChange={(event) => onChange(event.target.value)} />
      </div>
    </Field>
  );
}

export function AdminSettingsForm({ initial }: { initial: Settings }) {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings>(initial);
  const [hour, setHour] = useState(toDollars(initial.pricing.machineHourCents));
  const [setup, setSetup] = useState(toDollars(initial.pricing.setupFeeCents));
  const [design, setDesign] = useState(toDollars(initial.pricing.designFeeCents));
  const [minimum, setMinimum] = useState(toDollars(initial.pricing.minItemCents));
  const [shipping, setShipping] = useState(toDollars(initial.pricing.shippingFlatCents));
  const [freeOver, setFreeOver] = useState(toDollars(initial.pricing.shippingFreeOverCents));
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ saved: boolean; problem?: { message: string; field?: string } }>({ saved: false });

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }));
    setState({ saved: false });
  };
  const setMaterial = (id: string, change: { enabled?: boolean; pricePerGramCents?: number }) =>
    set(
      'materials',
      settings.materials.map((m) => (m.id === id ? { ...m, ...change } : m)),
    );

  async function save() {
    setBusy(true);
    setState({ saved: false });
    try {
      await api('/api/admin/settings', { body: { settings: { ...settings, pricing: { ...settings.pricing, machineHourCents: toCents(hour), setupFeeCents: toCents(setup), designFeeCents: toCents(design), minItemCents: toCents(minimum), shippingFlatCents: toCents(shipping), shippingFreeOverCents: freeOver.trim() === '' ? null : toCents(freeOver) } } }, method: 'PUT' });
      setState({ saved: true });
      router.refresh();
    } catch (caught) {
      setState({ saved: false, problem: { message: caught instanceof Error ? caught.message : 'Not saved. Try again.', field: caught instanceof ApiError ? caught.field : undefined } });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-ink">Prices</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <MoneyBox id="set-hour" label="Printer time, per hour" value={hour} onChange={setHour} hint="Covers the machine, power and wear." />
          <MoneyBox id="set-setup" label="Setup, per order" value={setup} onChange={setSetup} hint="Bed preparation and cleaning, once per order." />
          <MoneyBox id="set-design" label="Design and review, per custom request" value={design} onChange={setDesign} hint="The maker's time modelling and checking." />
          <MoneyBox id="set-minimum" label="Lowest price for any one item" value={minimum} onChange={setMinimum} />
          <MoneyBox id="set-shipping" label="Shipping, per order" value={shipping} onChange={setShipping} />
          <MoneyBox id="set-free" label="Free shipping from" value={freeOver} onChange={setFreeOver} hint="Leave empty for no free threshold." />
        </div>
        <Field label="An estimate stays good for" htmlFor="set-valid" hint="Days. A price older than this is worked out again.">
          <input id="set-valid" className="field max-w-32" type="number" min={1} max={90} value={settings.pricing.validDays} onChange={(event) => set('pricing', { ...settings.pricing, validDays: Math.max(1, Math.round(Number(event.target.value) || 1)) })} />
        </Field>
      </section>

      <section className="card space-y-3 p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-ink">Materials</h2>
        <p className="text-sm text-muted">A material that is switched off cannot be chosen anywhere in the shop. The price is per gram of filament.</p>
        <ul className="divide-y divide-line">
          {MATERIAL_ORDER.map((id) => {
            const offer = settings.materials.find((m) => m.id === id) ?? { id, enabled: false, pricePerGramCents: MATERIALS[id].pricePerGramCents };
            return (
              <li key={id} className="flex flex-wrap items-center gap-3 py-2.5">
                <label className="flex min-w-44 flex-1 cursor-pointer items-center gap-2.5 text-sm font-bold text-ink">
                  <input type="checkbox" className="h-4 w-4 accent-brand" checked={offer.enabled} onChange={(event) => setMaterial(id, { enabled: event.target.checked })} />
                  {MATERIALS[id].label}
                </label>
                <span className="text-xs text-muted">{MATERIALS[id].strength} · up to {MATERIALS[id].maxTempC} °C</span>
                <div className="relative w-28">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-muted" aria-hidden="true">
                    $
                  </span>
                  <input aria-label={`Price per gram of ${MATERIALS[id].label}`} className="field h-10 pl-7 py-0 tabular" type="number" inputMode="decimal" min={0} step="0.001" value={(offer.pricePerGramCents / 100).toFixed(3)} onChange={(event) => setMaterial(id, { pricePerGramCents: Math.round(Number(event.target.value) * 1000) / 10 })} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-lg font-extrabold text-ink">The shop</h2>
        <Field label="Usually ships within" htmlFor="set-lead" hint="Working days after payment. Shown on products and at checkout.">
          <div className="flex items-center gap-2">
            <input id="set-lead" className="field max-w-24" type="number" min={0} max={60} value={settings.leadDays} onChange={(event) => set('leadDays', Math.max(0, Math.round(Number(event.target.value) || 0)))} />
            <span className="text-sm text-ink-soft">days</span>
          </div>
        </Field>
        <Field label="Notice on the front page and at checkout" htmlFor="set-notice" hint="For a holiday or a busy spell. Leave empty to show nothing.">
          <input id="set-notice" className="field" maxLength={160} value={settings.notice} onChange={(event) => set('notice', event.target.value)} placeholder="Closed 24 to 26 December. Orders placed then ship from the 29th." />
        </Field>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand" checked={settings.customRequestsOpen} onChange={(event) => set('customRequestsOpen', event.target.checked)} />
          <span>
            <span className="font-extrabold">Take custom requests</span>
            <span className="block text-muted">Off while the queue is long. Buyers can still fill the form in; the button to send waits until it is back on.</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm leading-relaxed text-ink">
          <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-brand" checked={settings.showCameraToBuyers} onChange={(event) => set('showCameraToBuyers', event.target.checked)} />
          <span>
            <span className="font-extrabold">Let buyers watch the printer camera</span>
            <span className="block text-muted">Off: a buyer sees only the progress of their own print, never the workshop.</span>
          </span>
        </label>
      </section>

      <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface/95 p-3 shadow-pop backdrop-blur lg:bottom-4">
        <Button type="submit" size="lg" loading={busy}>
          Save settings
        </Button>
        {state.saved && (
          <p className="text-sm font-bold text-ok" role="status">
            Saved. The shop uses these straight away.
          </p>
        )}
        {state.problem && <Alert tone="danger">{state.problem.message}</Alert>}
      </div>
    </form>
  );
}
