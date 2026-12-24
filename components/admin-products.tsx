'use client';

// The shop's products for the maker: what is on the shelf, at what price, and
// the words on each page.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field } from '@/components/ui';
import { api, money } from '@/lib/client';
import type { PictureFile } from '@/lib/pictures';

export interface ProductView {
  id: string;
  slug: string;
  name: string;
  category: 'fun' | 'part';
  tagline: string;
  description: string;
  /** Null: the price follows size and material. */
  priceCents: number | null;
  leadDays: number;
  active: boolean;
  featured: boolean;
  /** Null for a product with no model of its own. */
  picture: PictureFile | null;
}

export function AdminProducts({ initial }: { initial: ProductView[] }) {
  const router = useRouter();
  const [products, setProducts] = useState(initial);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);

  /** Sends one change and keeps what the server stored. If it refuses, the page is as it was. */
  async function change(id: string, patch: Record<string, unknown>): Promise<boolean> {
    setBusy(id);
    setProblem(null);
    try {
      const result = await api<{ product: ProductView }>(`/api/admin/products/${id}`, { body: patch, method: 'PATCH' });
      setProducts((current) => current.map((p) => (p.id === id ? { ...p, ...result.product, picture: p.picture } : p)));
      router.refresh();
      return true;
    } catch (caught) {
      setProblem({ id, message: caught instanceof Error ? caught.message : 'Not saved. Try again.' });
      return false;
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {problem && (
        <Alert tone="danger" className="mb-2">
          {problem.message}
        </Alert>
      )}
      {products.map((product) => (
        <article key={product.id} className={`card p-4 ${!product.active ? 'opacity-70' : ''}`}>
          <div className="flex flex-col gap-4 sm:flex-row">
            <Link href={`/shop/${product.slug}`} className="flex h-32 w-44 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-surface-2 no-underline" aria-label={`${product.name} on the shop`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- the picture is a file this shop made, already the right size */}
              {product.picture && <img src={product.picture.url} width={product.picture.width} height={product.picture.height} alt="" loading="lazy" decoding="async" className="h-full w-full object-contain" />}
            </Link>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-lg font-extrabold text-ink">
                  <Link href={`/shop/${product.slug}`} className="py-1.5 no-underline hover:text-brand">
                    {product.name}
                  </Link>
                </h2>
                <span className="text-xs font-bold uppercase tracking-wider text-muted">{product.category === 'part' ? 'Replacement part' : 'Fun thing'}</span>
              </div>
              <p className="text-sm text-ink-soft">{product.tagline}</p>
              <p className="tabular mt-1.5 text-sm">
                <span className="font-extrabold text-ink">{product.priceCents == null ? 'Priced by size and material' : money(product.priceCents)}</span>
                <span className="text-muted"> · ships in about {product.leadDays} {product.leadDays === 1 ? 'day' : 'days'}</span>
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-2 sm:w-56">
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm font-bold text-ink">
                On the shelf
                <input type="checkbox" className="h-4 w-4 accent-brand" checked={product.active} disabled={busy === product.id} onChange={(event) => void change(product.id, { active: event.target.checked })} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2 text-sm font-bold text-ink">
                On the front page
                <input type="checkbox" className="h-4 w-4 accent-brand" checked={product.featured} disabled={busy === product.id || !product.active} onChange={(event) => void change(product.id, { featured: event.target.checked })} />
              </label>
              <Button variant="secondary" size="sm" onClick={() => setEditing(editing === product.id ? null : product.id)}>
                {editing === product.id ? 'Close' : 'Edit'}
              </Button>
            </div>
          </div>
          {editing === product.id && (
            <EditForm
              product={product}
              busy={busy === product.id}
              onSave={async (patch) => {
                if (await change(product.id, patch)) setEditing(null);
              }}
            />
          )}
        </article>
      ))}
    </div>
  );
}

function EditForm({ product, busy, onSave }: { product: ProductView; busy: boolean; onSave: (patch: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState(product.name);
  const [tagline, setTagline] = useState(product.tagline);
  const [description, setDescription] = useState(product.description);
  const [price, setPrice] = useState(product.priceCents == null ? '' : (product.priceCents / 100).toFixed(2));
  const [lead, setLead] = useState(String(product.leadDays));

  return (
    <form
      className="mt-4 space-y-4 border-t border-line pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({ name, tagline, description, priceCents: price.trim() === '' ? null : Number(price.replace(/[^0-9.]/g, '')) * 100, leadDays: Number(lead) });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor={`p-${product.id}-name`}>
          <input id={`p-${product.id}-name`} className="field" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label="Tagline" htmlFor={`p-${product.id}-tagline`} hint="One line under the name.">
          <input id={`p-${product.id}-tagline`} className="field" maxLength={140} value={tagline} onChange={(event) => setTagline(event.target.value)} />
        </Field>
      </div>
      <Field label="Description" htmlFor={`p-${product.id}-description`} hint="What it is, what it is for, honest limits. The fit and strength limits are listed on every product page anyway.">
        <textarea id={`p-${product.id}-description`} className="field" rows={5} maxLength={4000} value={description} onChange={(event) => setDescription(event.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Fixed price" htmlFor={`p-${product.id}-price`} hint="In dollars. Leave empty and the price follows size and material.">
          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-muted" aria-hidden="true">
              $
            </span>
            <input id={`p-${product.id}-price`} className="field pl-8 tabular" inputMode="decimal" min={0} step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="by size" />
          </div>
        </Field>
        <Field label="Ships in about" htmlFor={`p-${product.id}-lead`} hint="Days after payment.">
          <div className="flex items-center gap-2">
            <input id={`p-${product.id}-lead`} className="field max-w-24" type="number" min={0} max={60} value={lead} onChange={(event) => setLead(event.target.value)} />
            <span className="text-sm text-ink-soft">days</span>
          </div>
        </Field>
      </div>
      <Button type="submit" loading={busy}>
        Save
      </Button>
    </form>
  );
}
