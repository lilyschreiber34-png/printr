// A product as it appears in a grid: its picture, name and starting price.
import Link from 'next/link';
import type { Product } from '@/lib/catalog';
import { normalizeOptions, productMaterials, resolveProduct } from '@/lib/catalog';
import type { MaterialId } from '@/lib/materials';
import { pictureFile } from '@/lib/pictures';
import { offeredMaterials, priced, type ShopSettings } from '@/lib/settings';
import { ProductPicture } from '@/components/product-picture';
import { Money } from '@/components/ui';

/** The fixed price, or the cheapest way to buy one at its usual size. Order-level fees are added at checkout. */
export function fromPriceCents(product: Product, settings: ShopSettings): number {
  if (product.priceCents != null) return product.priceCents;
  const { facts } = resolveProduct(product, normalizeOptions(product, null));
  const materials = productMaterials(product, offeredMaterials(settings).map((m) => m.id));
  let best = Infinity;
  for (const material of materials.length > 0 ? materials : (['pla'] as MaterialId[])) {
    best = Math.min(best, priced(settings, { shape: facts, material, quantity: 1, custom: false, perOrderFees: false }).perItemCents);
  }
  return best;
}

export function ProductCard({ product, settings, className = '' }: { product: Product; settings: ShopSettings; className?: string }) {
  const picture = pictureFile(product, { width: 240, layers: 18 });
  const price = product.priceCents != null ? product.priceCents : fromPriceCents(product, settings);
  // The card goes by its own width, not the screen's (that is what `@container` is for): narrow, with
  // two of them across on a phone, it is a picture, a name and a price; from 17rem wide it also says
  // what kind of thing it is, what it is for, and how soon it ships.
  return (
    <Link
      href={`/shop/${product.slug}`}
      className={`card @container group block overflow-hidden no-underline transition hover:-translate-y-0.5 hover:shadow-pop ${className}`}
    >
      <div className="bed relative aspect-square @[17rem]:aspect-[5/4]">
        {product.template ? <ProductPicture file={picture} name={product.name} /> : null}
      </div>
      <div className="p-3 @[17rem]:p-4">
        <p className="hidden text-xs font-bold uppercase tracking-wider text-brand @[17rem]:block">{product.category === 'part' ? 'Replacement part' : 'Fun thing'}</p>
        <h3 className="text-base leading-tight font-extrabold text-ink @[17rem]:mt-1 @[17rem]:text-lg">{product.name}</h3>
        <p className="mt-0.5 hidden line-clamp-2 text-sm leading-snug text-muted @[17rem]:block">{product.tagline}</p>
        <p className="mt-2 flex flex-col gap-0.5 @[17rem]:mt-3 @[17rem]:flex-row @[17rem]:items-baseline @[17rem]:justify-between @[17rem]:gap-2">
          <span className="text-ink">
            {product.priceCents == null && <span className="text-xs font-bold text-muted @[17rem]:text-sm">from </span>}
            <Money cents={price} className="text-base font-extrabold @[17rem]:text-lg" />
          </span>
          <span className="hidden text-xs font-semibold text-muted @[17rem]:inline">Ships in about {product.leadDays} {product.leadDays === 1 ? 'day' : 'days'}</span>
        </p>
      </div>
    </Link>
  );
}
