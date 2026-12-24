// The shop: everything ready to be sized, coloured and ordered.
import type { Metadata } from 'next';
import Link from 'next/link';
import { Search, X } from 'lucide-react';
import { ProductCard } from '@/components/product-card';
import { listProducts } from '@/lib/catalog';
import { getSettings } from '@/lib/settings';
import { Empty, PageWidth } from '@/components/ui';

export const metadata: Metadata = { title: 'Shop', description: 'Replacement parts and fun things, sized, coloured and priced to order.' };

const FILTERS = [
  { id: '', label: 'Everything' },
  { id: 'part', label: 'Replacement parts' },
  { id: 'fun', label: 'Fun things' },
];

const HEADINGS = {
  '': ['Everything in the shop', 'Parametric designs: change the measurements, the material and the colour, and see the price before you order.'],
  part: ['Replacement parts', 'A knob, a bracket, a clip, a foot. Start from one of these, set it to your measurements, and a maker checks it before it prints.'],
  fun: ['Fun things', 'Planters, figures, fidgets and games, in the size and colour you want.'],
};

export default async function ShopPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const category = query.category === 'fun' || query.category === 'part' ? query.category : undefined;
  const search = typeof query.q === 'string' ? query.q.slice(0, 80) : '';
  const [products, settings] = await Promise.all([listProducts({ category, search }), getSettings()]);
  const [title, blurb] = HEADINGS[category ?? ''];

  return (
    <PageWidth className="py-8 lg:py-12">
      <header className="max-w-2xl">
        <p className="text-sm font-extrabold uppercase tracking-wider text-brand">Shop</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl">{title}</h1>
        <p className="mt-2 text-lg text-ink-soft">{blurb}</p>
      </header>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by kind">
          {FILTERS.map((filter) => {
            const href = filter.id ? `/shop?category=${filter.id}${search ? `&q=${encodeURIComponent(search)}` : ''}` : search ? `/shop?q=${encodeURIComponent(search)}` : '/shop';
            const on = (filter.id || undefined) === category;
            return (
              <Link key={filter.id} href={href} className="chip no-underline" aria-pressed={on}>
                {filter.label}
              </Link>
            );
          })}
        </div>
        <form action="/shop" method="get" role="search" className="relative ml-auto w-full sm:w-80">
          {category && <input type="hidden" name="category" value={category} />}
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input type="search" name="q" defaultValue={search} placeholder="Search: knob, vase, clip…" aria-label="Search the shop" className="field pl-10 pr-10" />
          {search && (
            <Link href={category ? `/shop?category=${category}` : '/shop'} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink" aria-label="Clear the search">
              <X className="h-5 w-5" />
            </Link>
          )}
        </form>
      </div>

      {search && (
        <p className="mt-3 text-sm text-muted">
          {products.length === 0 ? 'Nothing matched' : `${products.length} ${products.length === 1 ? 'thing' : 'things'} for`} “{search}”.
        </p>
      )}

      {products.length === 0 ? (
        <Empty title="Nothing here yet">
          Try another word, or{' '}
          <Link href="/custom" className="text-brand underline">
            describe what you need
          </Link>{' '}
          and a maker will model it.
        </Empty>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3 xl:grid-cols-4">
          {products.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} settings={settings} className="h-full" />
            </li>
          ))}
        </ul>
      )}

      <div className="card mt-10 strata flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-extrabold text-ink">Cannot find the part?</h2>
          <p className="mt-1 text-sm text-ink-soft">Send photos and measurements of the one you have, and we will model it to size.</p>
        </div>
        <Link href="/custom?type=part" className="inline-flex h-12 shrink-0 items-center rounded-full bg-carbon px-5 text-sm font-bold text-paper no-underline hover:bg-carbon-deep">
          Ask for a part
        </Link>
      </div>
    </PageWidth>
  );
}
