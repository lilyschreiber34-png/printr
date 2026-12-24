// The shop's products, for the maker.
import type { Metadata } from 'next';
import { AdminProducts, type ProductView } from '@/components/admin-products';
import { PageWidth } from '@/components/ui';
import { makerTitle, requireMaker } from '@/lib/auth';
import { listProducts } from '@/lib/catalog';
import { pictureFile } from '@/lib/pictures';

// The title is the page's own for the maker. Anyone else is told the page is not there, and is not told its name.
export async function generateMetadata(): Promise<Metadata> {
  return makerTitle('Products');
}

export default async function AdminProductsPage() {
  await requireMaker('/admin/products');
  const list = await listProducts({ activeOnly: false });
  const products: ProductView[] = list.map((product) => ({
    id: product.id,
    slug: product.slug,
    name: product.name,
    category: product.category,
    tagline: product.tagline,
    description: product.description,
    priceCents: product.priceCents,
    leadDays: product.leadDays,
    active: product.active,
    featured: product.featured,
    picture: product.template ? pictureFile(product, { width: 180, layers: 14 }) : null,
  }));
  const onShelf = products.filter((p) => p.active).length;
  return (
    <PageWidth>
      <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Products</h1>
      <p className="mt-1 text-ink-soft">
        {products.length} {products.length === 1 ? 'product' : 'products'}, {onShelf} on the shelf. A fixed price stays put whatever the size; with no fixed price the estimate follows size and material.
      </p>
      <div className="mt-6">
        <AdminProducts initial={products} />
      </div>
    </PageWidth>
  );
}
