// One product: the model to turn and change, the honest limits, and how to order it.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { ProductConfigurator } from '@/components/product-configurator';
import { pictureFile } from '@/lib/pictures';
import { ProductPicture } from '@/components/product-picture';
import { getProduct, listProducts, normalizeOptions, productMaterials, type Product } from '@/lib/catalog';
import { COLORS, MATERIALS } from '@/lib/materials';
import { getSettings, offeredMaterials } from '@/lib/settings';
import { RULES_TEXT } from '@/lib/rules';
import { PageWidth, SectionTitle } from '@/components/ui';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? { title: product.name, description: `${product.tagline} ${product.description}`.slice(0, 160) } : { title: 'Not found' };
}

/** What the buyer chose last time, when the link carries it: ?scale=1.2&material=petg&color=blue&p_length=40. */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProductPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const product = await getProduct((await params).slug);
  if (!product || (!product.active && !product.template)) notFound();
  const query = await searchParams;
  const extra = Object.fromEntries(Object.entries(query).filter(([key]) => key.startsWith('p_')).map(([key, value]) => [key.slice(2), first(value)]));
  const initial = normalizeOptions(product, { ...extra, scale: first(query.scale), material: first(query.material), color: first(query.color), quantity: first(query.quantity) });
  const settings = await getSettings();
  const materials = productMaterials(product, offeredMaterials(settings).map((m) => m.id));
  const colors = product.colors.length > 0 ? COLORS.filter((c) => product.colors.includes(c.id)) : COLORS;
  const rates = { pricing: settings.pricing, pricePerGram: Object.fromEntries(settings.materials.map((m) => [m.id, m.pricePerGramCents])) };
  const picture = product.template ? pictureFile(product, { width: 520, layers: 40, color: initial.color, tilt: 30 }) : null;
  const related = (await listProducts({ category: product.category })).filter((p) => p.id !== product.id).sort((a, b) => closeness(a, product) - closeness(b, product)).slice(0, 4);
  const limits = RULES_TEXT.fit.filter(([name]) => ['Size', 'Moving fits', 'Strength', 'Heat'].includes(name));

  return (
    <PageWidth className="py-6 lg:py-10">
      <nav aria-label="Breadcrumb" className="-mt-2 flex flex-wrap items-center gap-1 text-sm text-muted">
        <Link href="/shop" className="tap text-ink-soft no-underline hover:text-brand">
          Shop
        </Link>
        <ChevronRight className="h-4 w-4" />
        <Link href={`/shop?category=${product.category}`} className="tap text-ink-soft no-underline hover:text-brand">
          {product.category === 'part' ? 'Replacement parts' : 'Fun things'}
        </Link>
        <ChevronRight className="h-4 w-4" />
        <span className="tap font-bold text-ink">{product.name}</span>
      </nav>

      <header className="mb-6 max-w-3xl lg:mb-8">
        <p className="text-sm font-extrabold uppercase tracking-wider text-brand">{product.category === 'part' ? 'Replacement part' : 'Fun thing'}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl">{product.name}</h1>
        <p className="mt-2 text-lg text-ink-soft">{product.tagline}</p>
      </header>

      <ProductConfigurator
        product={{ id: product.id, slug: product.slug, name: product.name, category: product.category, template: product.template, leadDays: product.leadDays, priceCents: product.priceCents, scaleMin: product.scaleMin, scaleMax: product.scaleMax }}
        initial={{ shape: product.template, params: initial.params, scale: initial.scale, material: initial.material, color: initial.color, quantity: initial.quantity }}
        rates={rates}
        materials={materials.length > 0 ? materials : ['pla']}
        colors={colors}
        picture={picture}
      />

      <div className="mt-12 grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:gap-12">
        <div className="space-y-8">
          <section>
            <h2 className="text-2xl font-extrabold text-ink">About this item</h2>
            <p className="mt-2 text-base leading-relaxed text-ink-soft">{product.description}</p>
          </section>
          <section>
            <h2 className="text-2xl font-extrabold text-ink">What it can and cannot do</h2>
            <dl className="mt-3 space-y-3">
              {limits.map(([name, text]) => (
                <div key={name} className="card px-4 py-3">
                  <dt className="text-sm font-extrabold text-ink">{name}</dt>
                  <dd className="mt-0.5 text-sm leading-relaxed text-ink-soft">{text}</dd>
                </div>
              ))}
            </dl>
            <Link href="/rules" className="tap mt-3 inline-block text-sm font-bold text-brand no-underline hover:underline">
              All fit and strength limits
            </Link>
          </section>
        </div>
        <aside className="space-y-6">
          <section className="card p-5">
            <h2 className="text-lg font-extrabold text-ink">Materials you can choose</h2>
            <ul className="mt-3 space-y-3">
              {(materials.length > 0 ? materials : (['pla'] as const)).map((id) => {
                const m = MATERIALS[id];
                return (
                  <li key={id} className="text-sm leading-relaxed">
                    <span className="font-extrabold text-ink">{m.label}</span>
                    <span className="text-muted"> · {m.feel === 'flexible' ? 'flexible' : m.strength === 'very high' ? 'very strong' : m.strength === 'high' ? 'strong' : m.strength === 'medium' ? 'everyday strength' : 'light use'} · up to {m.maxTempC} °C</span>
                    <p className="text-ink-soft">{m.blurb}</p>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="card bg-surface-2 p-5">
            <h2 className="text-lg font-extrabold text-ink">How it reaches you</h2>
            <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-ink-soft">
              <li>Made to order and checked by a maker before it ships.</li>
              <li>Ships in about {product.leadDays} {product.leadDays === 1 ? 'day' : 'days'}, with tracking.</li>
              <li>Full refund any time before printing starts.</li>
            </ul>
            <Link href="/refund-policy" className="tap mt-3 inline-block text-sm font-bold text-brand no-underline hover:underline">
              Refund policy
            </Link>
          </section>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-14">
          <SectionTitle align="left" kicker="More like this" title={product.category === 'part' ? 'Other replacement parts' : 'Other fun things'} />
          <div className="mt-5 flex gap-4 overflow-x-auto pb-2 no-scrollbar">
            {related.map((other: Product) => (
              <div key={other.id} className="w-64 shrink-0">
                <RelatedCard product={other} />
              </div>
            ))}
          </div>
        </section>
      )}
    </PageWidth>
  );
}

/** Models that belong together on a shelf: the things that move in the hand. */
const KIN = ['critter', 'chain', 'spinner_coin', 'spinner', 'top'];

/** How near another product is to this one: the same model with another look first, then its cousins. */
function closeness(other: Product, product: Product): number {
  if (!other.template || !product.template) return 3;
  if (other.template === product.template) return 0;
  if (KIN.includes(other.template) && KIN.includes(product.template)) return 1;
  return 2;
}

function RelatedCard({ product }: { product: Product }) {
  const picture = pictureFile(product, { width: 220, layers: 18 });
  return (
    <Link href={`/shop/${product.slug}`} className="card block overflow-hidden no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
      <div className="bed relative aspect-[5/3]">
        {product.template && <ProductPicture file={picture} name={product.name} />}
      </div>
      <div className="p-3">
        <p className="font-extrabold text-ink">{product.name}</p>
        <p className="line-clamp-1 text-xs text-muted">{product.tagline}</p>
      </div>
    </Link>
  );
}
