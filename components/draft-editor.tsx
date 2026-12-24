'use client';

// The controls for a draft model: its measurements, size, material and
// colour, with the model itself turning beside them and the price following
// every change. Used for a shop product (the shape is fixed) and for the
// first draft of a custom request (the shape is a choice).
import { useState, type ReactNode } from 'react';
import { ModelViewer } from '@/components/model-viewer';
import { Alert, Field, Money } from '@/components/ui';
import { draftResult, fittingScale, MAX_SIZE_MM, type Draft, type DraftResult, type RateCard } from '@/lib/catalog-shared';
import { normalizeParams, type ParamDef, type PartTemplate } from '@/lib/cad/parts';
import { MATERIALS, colorById, type Color, type MaterialId } from '@/lib/materials';
import type { PictureFile } from '@/lib/pictures';
import { formatGrams, formatHours } from '@/lib/pricing';

export interface DraftEditorProps {
  /** The shapes to choose from. One means the shape is fixed. */
  templates: PartTemplate[];
  draft: Draft;
  onChange: (next: Partial<Draft>) => void;
  rates: RateCard;
  materials: MaterialId[];
  colors: Color[];
  scaleMin: number;
  scaleMax: number;
  /** A custom request carries the design and review fee. */
  custom: boolean;
  /** A product with a price that does not follow the size. */
  fixedEachCents?: number | null;
  /** The picture of the model as a file, standing in until the 3D view is up. */
  picture?: PictureFile | null;
  /** What comes after the controls: a price and a button, or a word on what is still needed. */
  children: (result: DraftResult) => ReactNode;
}

export function DraftEditor({ templates, draft, onChange, rates, materials, colors, scaleMin, scaleMax, custom, fixedEachCents, picture, children }: DraftEditorProps) {
  const [shown, setShown] = useState(false);
  // Text as it is typed, so a half-written number does not snap back.
  const [typed, setTyped] = useState<Record<string, string>>({});

  // The shapes on offer. One that is not picked but found (the outline of a photo) is built when it is the draft, and never listed.
  const pickers = templates.filter((t) => !t.hidden);
  const template = templates.find((t) => t.id === draft.shape) ?? pickers[0] ?? null;
  // A fixed id rather than React's: this editor is the only one on the page, and React's numbering of a
  // component that is the sole child of its parent has been seen to differ between the server and the browser.
  const id = `draft-${template?.id ?? 'none'}`;
  const shape = template?.id ?? null;
  // Worked out straight from the props, as anything else that follows from them; nothing here is kept by hand.
  const params = template ? normalizeParams(template, draft.params) : {};
  const result = draftResult({ ...draft, shape, params }, rates, { custom, fixedEachCents });
  const material = MATERIALS[draft.material] ?? MATERIALS.pla;
  const color = colorById(draft.color);

  const set = (next: Partial<Draft>) => onChange(next);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start">
      <div className="lg:sticky lg:top-20">
        <div className="bed relative aspect-square w-full overflow-hidden rounded-2xl border border-line sm:aspect-[5/4] lg:aspect-square">
          {/* eslint-disable-next-line @next/next/no-img-element -- the picture is a file this shop made, standing in until the 3D view is up */}
          {picture && !shown && <img src={picture.url} width={picture.width} height={picture.height} alt="" className="absolute inset-0 h-full w-full p-6 object-contain" />}
          <ModelViewer
            mesh={result.mesh ? { positions: result.mesh.positions, indices: result.mesh.indices } : null}
            color={color.hex}
            label={template?.label ?? 'Model'}
            elevation={template?.view?.tilt}
            onShown={() => setShown(true)}
          />
        </div>
        <p className="mt-2 text-center text-xs text-muted lg:hidden">Drag the model to turn it. Pinch to zoom.</p>
        {result.template && result.mesh && (
          // Four figures, two to a row on a phone, so the size stays on one line. The height is the last of the three sizes.
          <dl className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            <Fact label="Size" value={result.size.map((mm) => (mm >= 100 ? Math.round(mm) : Math.round(mm * 10) / 10)).join(' × ') + ' mm'} />
            <Fact label="Plastic" value={formatGrams(result.grams)} />
            <Fact label="Print time" value={formatHours(result.hours)} />
            <Fact label="Each" value={<Money cents={result.eachCents ?? 0} />} />
          </dl>
        )}
      </div>

      <div className="space-y-6">
        {pickers.length > 1 && (
          <Field label="Start from a shape" hint="Pick the closest one and change its measurements. The maker fixes what is not right.">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {pickers.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setTyped({});
                    set({ shape: t.id, params: {} });
                  }}
                  aria-pressed={t.id === shape}
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left text-sm font-bold transition ${t.id === shape ? 'border-brand bg-brand-soft text-brand' : 'border-line-strong text-ink hover:border-ink-soft'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </Field>
        )}

        {template && (
          <div className="space-y-4">
            {template.params.map((def) => (
              <ParamField
                key={def.key}
                def={def}
                id={`${id}-${def.key}`}
                typed={typed[def.key] ?? ''}
                value={params[def.key]}
                onType={(text) => {
                  setTyped((t) => ({ ...t, [def.key]: text }));
                  set({ params: { ...params, [def.key]: text } });
                }}
                onSlide={(value) => {
                  setTyped((t) => ({ ...t, [def.key]: '' }));
                  set({ params: { ...params, [def.key]: value } });
                }}
              />
            ))}
          </div>
        )}

        <Field label="Overall size" hint={`${Math.round(scaleMin * 100)}% to ${Math.round(scaleMax * 100)}% of the measurements above.`} htmlFor={`${id}-scale`}>
          <div className="flex items-center gap-3">
            <input
              id={`${id}-scale`}
              type="range"
              className="flex-1 accent-brand"
              min={scaleMin}
              max={scaleMax}
              step={0.05}
              value={Math.min(scaleMax, Math.max(scaleMin, draft.scale))}
              onChange={(e) => set({ scale: Number(e.target.value) })}
            />
            <output className="tabular w-14 text-right text-sm font-extrabold text-ink" htmlFor={`${id}-scale`}>
              {Math.round(draft.scale * 100)}%
            </output>
          </div>
        </Field>
        {result.reduced && (
          <Alert tone="warning">
            At {Math.round(draft.scale * 100)}% this would not fit on the printer (nothing over {MAX_SIZE_MM} mm), so it is drawn at{' '}
            {Math.round(fittingScale(template!.size(params), draft.scale) * 100)}%. The maker will confirm the final size.
          </Alert>
        )}

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold text-ink">Material</legend>
          {/* As many across as fit, so a long name like "Polycarbonate" never runs past its tile. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2">
            {materials.map((id_) => {
              const m = MATERIALS[id_];
              const on = id_ === draft.material;
              return (
                <button
                  key={id_}
                  type="button"
                  onClick={() => set({ material: id_ })}
                  aria-pressed={on}
                  className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${on ? 'border-brand bg-brand-soft' : 'border-line-strong hover:border-ink-soft'}`}
                >
                  <span className={`block text-sm font-extrabold ${on ? 'text-brand' : 'text-ink'}`}>{m.label}</span>
                  <span className="block text-xs leading-snug text-muted">{m.feel === 'flexible' ? 'Flexible' : m.strength === 'very high' ? 'Very strong' : m.strength === 'high' ? 'Strong' : m.strength === 'medium' ? 'Everyday strength' : 'Light use'}</span>
                </button>
              );
            })}
          </div>
          <p className="text-xs leading-relaxed text-muted">
            {material.blurb} Softens around {material.maxTempC} °C. {material.outdoorOk ? 'Fine outdoors.' : 'Keep it indoors.'}
          </p>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold text-ink">Colour</legend>
          <div className="flex flex-wrap gap-2.5">
            {colors.map((c) => {
              const on = c.id === draft.color;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  aria-pressed={on}
                  onClick={() => set({ color: c.id })}
                  className={`h-9 w-9 cursor-pointer rounded-full border-2 transition ${on ? 'border-ink ring-2 ring-brand ring-offset-2 ring-offset-surface' : 'border-line-strong hover:scale-110'}`}
                  style={{ background: c.hex }}
                />
              );
            })}
          </div>
          <p className="text-xs text-muted">{color.label}</p>
        </fieldset>

        <Field label="How many" hint={draft.quantity > 1 ? `About ${formatGrams(result.grams * draft.quantity)} of plastic and ${formatHours(result.hours * draft.quantity)} of printing in all.` : undefined} htmlFor={`${id}-quantity`}>
          <Stepper id={`${id}-quantity`} value={draft.quantity} min={1} max={20} onChange={(quantity) => set({ quantity })} />
        </Field>

        {children(result)}
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl bg-surface-2 px-2 py-2">
      <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{label}</dt>
      <dd className="tabular mt-0.5 text-xs font-extrabold leading-tight text-ink sm:text-sm">{value}</dd>
    </div>
  );
}

/** One measurement: a box to type in, and a slider when there is room to slide. */
function ParamField({ def, id, value, typed, onType, onSlide }: { def: ParamDef; id: string; value: number | string; typed: string; onType: (text: string) => void; onSlide: (value: number) => void }) {
  if (def.type === 'choice') {
    return (
      <Field label={def.label} hint={def.help} htmlFor={id}>
        <select id={id} className="field" value={String(value)} onChange={(e) => onType(e.target.value)}>
          {def.choices?.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>
    );
  }
  const number = Number(value);
  const min = def.min ?? 0;
  const max = def.max ?? 1000;
  const step = def.step ?? 1;
  const unit = def.type === 'length' ? 'mm' : def.type === 'angle' ? '°' : def.type === 'count' ? '' : '';
  const inches = def.type === 'length' && Number.isFinite(number) ? (number / 25.4).toFixed(2) : null;
  return (
    <Field label={def.label} hint={def.help ?? (inches ? `${inches} in · between ${min} and ${max} mm` : undefined)} htmlFor={id}>
      <div className="flex items-center gap-3">
        <input id={id} type="number" className="field w-28 text-right" inputMode="decimal" min={min} max={max} step={step} value={typed || String(number)} onChange={(e) => onType(e.target.value)} />
        {max - min > step * 3 && (
          <input type="range" className="min-w-0 flex-1 accent-brand" aria-label={`${def.label}, slide to change`} min={min} max={max} step={step} value={Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min} onChange={(e) => onSlide(Number(e.target.value))} />
        )}
        {unit && <span className="w-7 text-sm font-semibold text-muted">{unit}</span>}
      </div>
    </Field>
  );
}

export function Stepper({ id, value, min, max, onChange, label = 'Quantity' }: { id?: string; value: number; min: number; max: number; onChange: (value: number) => void; label?: string }) {
  return (
    <div className="inline-flex items-center rounded-xl border border-line-strong" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="One fewer" className="h-11 w-11 cursor-pointer text-xl font-extrabold text-ink-soft hover:text-ink">
        −
      </button>
      <output id={id} className="tabular w-10 text-center text-base font-extrabold text-ink" htmlFor={id}>
        {value}
      </output>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label="One more" className="h-11 w-11 cursor-pointer text-xl font-extrabold text-ink-soft hover:text-ink">
        +
      </button>
    </div>
  );
}
