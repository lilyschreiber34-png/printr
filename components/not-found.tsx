// A link that leads nowhere. Plain about it, and a way back.
import { Compass, Package, Sparkles } from 'lucide-react';
import { Button, PageWidth } from '@/components/ui';

export function NotFound() {
  return (
    <PageWidth className="py-16 sm:py-24">
      <div className="mx-auto max-w-xl text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-soft text-brand" aria-hidden="true">
          <Compass className="h-8 w-8" />
        </span>
        <p className="mt-6 text-sm font-extrabold uppercase tracking-wider text-brand">Page not found</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">This page is not here</h1>
        <p className="mt-3 text-lg leading-relaxed text-ink-soft">The link may be old, or typed with a letter off. Nothing of yours is lost: your orders are where you left them.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button href="/">Back to the front page</Button>
          <Button href="/orders" variant="secondary">
            <Package className="h-5 w-5" />
            Your orders
          </Button>
          <Button href="/custom" variant="secondary">
            <Sparkles className="h-5 w-5" />
            Ask for something
          </Button>
        </div>
      </div>
    </PageWidth>
  );
}
