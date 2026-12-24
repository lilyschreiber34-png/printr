'use client';

// The instant estimate: pick any shape, change its measurements, material
// and colour, and see what it would cost before asking for it.
import Link from 'next/link';
import { useState } from 'react';
import { DraftEditor } from '@/components/draft-editor';
import { Button, Money } from '@/components/ui';
import { pickable } from '@/lib/cad/parts';
import type { Draft, RateCard } from '@/lib/catalog-shared';
import { COLORS, type MaterialId } from '@/lib/materials';
import { shippingFor } from '@/lib/pricing';
import { money } from '@/lib/client';

type Kind = 'part' | 'fun';

export function EstimateTool({ rates, materials, leadDays }: { rates: RateCard; materials: MaterialId[]; leadDays: number }) {
  const [kind, setKind] = useState<Kind>('part');
  const templates = pickable(kind);
  const [draft, setDraft] = useState<Draft>({ shape: templates[0]!.id, params: {}, scale: 1, material: 'pla', color: 'orange', quantity: 1 });

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Kind of shape" className="flex flex-wrap gap-2">
        {(['part', 'fun'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              const first = pickable(value)[0]!;
              setDraft((current) => ({ ...current, shape: first.id, params: {} }));
            }}
            className={`inline-flex h-11 cursor-pointer items-center rounded-xl border px-4 text-sm font-bold transition ${kind === value ? 'border-carbon bg-carbon text-paper' : 'border-line-strong text-ink-soft hover:border-ink-soft'}`}
          >
            {value === 'part' ? 'Replacement parts' : 'Fun things'}
          </button>
        ))}
      </div>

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
        {(result) => {
          const quantity = Math.max(1, draft.quantity);
          const items = (result.eachCents ?? 0) * quantity;
          // What a made-to-measure request adds on top: the design work, the setup, and the postage.
          const subtotal = items + rates.pricing.designFeeCents + rates.pricing.setupFeeCents;
          const shipping = shippingFor(subtotal, rates.pricing);
          return (
            <div className="card space-y-3 bg-surface-2 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-bold text-ink-soft">Estimate, each</span>
                <span className="tabular text-xl font-extrabold text-ink">
                  <Money cents={result.eachCents ?? 0} />
                </span>
              </div>
              <dl className="space-y-1 border-t border-line pt-3 text-sm">
                <div className="flex justify-between text-ink-soft">
                  <dt>
                    {quantity} × printed
                  </dt>
                  <dd className="tabular">
                    <Money cents={items} />
                  </dd>
                </div>
                <div className="flex justify-between text-ink-soft">
                  <dt>Design and review</dt>
                  <dd className="tabular">
                    <Money cents={rates.pricing.designFeeCents} />
                  </dd>
                </div>
                <div className="flex justify-between text-ink-soft">
                  <dt>Setup</dt>
                  <dd className="tabular">
                    <Money cents={rates.pricing.setupFeeCents} />
                  </dd>
                </div>
                <div className="flex justify-between text-ink-soft">
                  <dt>Shipping</dt>
                  <dd className="tabular">{shipping === 0 ? 'Free' : <Money cents={shipping} />}</dd>
                </div>
                <div className="flex items-baseline justify-between pt-2 text-base font-extrabold text-ink">
                  <dt>As a custom request</dt>
                  <dd className="tabular text-xl">
                    <Money cents={subtotal + shipping} />
                  </dd>
                </div>
              </dl>
              <p className="text-xs leading-relaxed text-muted">
                A starting point. The maker rebuilds it from your photos and measurements, and you approve that design and its price before paying. Ships in about {leadDays} {leadDays === 1 ? 'day' : 'days'}.
              </p>
              <Button href={`/custom?type=${kind}&shape=${draft.shape ?? ''}`} variant="dark" className="w-full">
                Ask for this
              </Button>
              <p className="text-center text-xs text-muted">
                Or browse the{' '}
                <Link href={`/shop?category=${kind}`} className="font-bold text-brand underline">
                  {kind === 'part' ? 'replacement parts' : 'fun things'}
                </Link>{' '}
                already priced.
              </p>
            </div>
          );
        }}
      </DraftEditor>
      <p className="text-xs leading-relaxed text-muted">The estimate is worked out from the model&rsquo;s volume, surface and height, the material&rsquo;s price per gram and about {money(rates.pricing.machineHourCents)} per printer-hour. The final price is set by the maker with your design.</p>
    </div>
  );
}
