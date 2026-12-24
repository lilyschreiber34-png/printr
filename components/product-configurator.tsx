'use client';

// A shop product with the controls to size, colour and price it, and the
// buttons that put it in the cart.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Money } from '@/components/ui';
import { useCart } from '@/components/cart';
import { DraftEditor } from '@/components/draft-editor';
import { describeOptions, type Draft, type RateCard } from '@/lib/catalog-shared';
import { getTemplate } from '@/lib/cad/parts';
import type { PictureFile } from '@/lib/pictures';
import { MATERIALS, type Color, type MaterialId } from '@/lib/materials';
import { formatGrams, formatHours } from '@/lib/pricing';

export interface ProductConfig {
  id: string;
  slug: string;
  name: string;
  category: 'fun' | 'part';
  template: string | null;
  leadDays: number;
  priceCents: number | null;
  scaleMin: number;
  scaleMax: number;
}

export function ProductConfigurator({
  product,
  initial,
  rates,
  materials,
  colors,
  picture,
}: {
  product: ProductConfig;
  initial: Draft;
  rates: RateCard;
  materials: MaterialId[];
  colors: Color[];
  picture: PictureFile | null;
}) {
  const [draft, setDraft] = useState<Draft>(initial);
  const { add, setOpen } = useCart();
  const router = useRouter();
  const template = getTemplate(product.template);
  const material = MATERIALS[draft.material] ?? MATERIALS.pla;

  return (
    <DraftEditor
      templates={template ? [template] : []}
      draft={draft}
      onChange={(next) => setDraft((current) => ({ ...current, ...next }))}
      rates={rates}
      materials={materials}
      colors={colors}
      scaleMin={product.scaleMin}
      scaleMax={product.scaleMax}
      custom={false}
      fixedEachCents={product.priceCents}
      picture={picture}
    >
      {(result) => {
        const line = () => ({
          productId: product.id,
          slug: product.slug,
          name: product.name,
          category: product.category,
          options: { ...draft, shape: template!.id, params: result.params },
          unitCents: result.eachCents ?? 0,
          summary: describeOptions(result.size, draft.scale, draft.material, draft.color),
        });
        return (
          <div className="card space-y-3 bg-surface-2 p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-bold text-ink-soft">{product.priceCents != null ? 'Price' : 'Estimate'}</span>
              <span className="text-xs text-muted">
                <Money cents={result.eachCents ?? 0} /> each
              </span>
            </div>
            <p className="tabular text-3xl font-extrabold text-ink">
              <Money cents={result.lineCents ?? 0} />
              {draft.quantity > 1 && <span className="ml-2 text-sm font-bold text-muted">for {draft.quantity}</span>}
            </p>
            <p className="text-xs leading-relaxed text-muted">
              About {formatGrams(result.grams)} of {material.label} and {formatHours(result.hours)} on the printer, each. Setup and shipping are added at checkout.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                variant="dark"
                onClick={() => {
                  add(line(), draft.quantity);
                  setOpen(true);
                }}
              >
                Add to cart
              </Button>
              <Button
                onClick={() => {
                  add(line(), draft.quantity);
                  router.push('/checkout');
                }}
              >
                Buy now
              </Button>
            </div>
            <p className="text-center text-xs text-muted">Made to order · ships in about {product.leadDays} {product.leadDays === 1 ? 'day' : 'days'}</p>
          </div>
        );
      }}
    </DraftEditor>
  );
}
