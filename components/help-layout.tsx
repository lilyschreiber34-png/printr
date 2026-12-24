// The frame the help and policy pages share: a title, the text, and a list
// of the other pages beside it.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PageWidth } from '@/components/ui';

const PAGES: [string, string][] = [
  ['/how-it-works', 'How it works'],
  ['/rules', 'What we print'],
  ['/refund-policy', 'Refund policy'],
  ['/faq', 'Questions'],
  ['/terms', 'Terms'],
  ['/privacy', 'Privacy'],
];

export function HelpLayout({ path, kicker, title, intro, children }: { path: string; kicker: string; title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <PageWidth className="py-8 sm:py-12">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_15rem] lg:items-start">
        <article className="max-w-2xl">
          <p className="text-sm font-extrabold uppercase tracking-wider text-brand">{kicker}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl">{title}</h1>
          <p className="mt-3 text-lg leading-relaxed text-ink-soft">{intro}</p>
          <div className="mt-8 space-y-8 text-base leading-relaxed text-ink-soft">{children}</div>
        </article>
        <nav aria-label="Help pages" className="lg:sticky lg:top-24">
          <p className="text-xs font-extrabold uppercase tracking-wider text-muted">Help</p>
          <ul className="mt-2 flex flex-wrap gap-2 lg:flex-col lg:gap-0 lg:divide-y lg:divide-line">
            {PAGES.filter(([href]) => href !== path).map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="inline-flex min-h-11 items-center rounded-xl px-3 py-2 text-sm font-bold text-ink-soft no-underline transition hover:bg-bg-soft hover:text-ink lg:w-full lg:rounded-none lg:px-0">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </PageWidth>
  );
}

/** A titled piece of a help page. */
export function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-2xl font-extrabold text-ink">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm leading-relaxed text-ink">{children}</p>;
}
