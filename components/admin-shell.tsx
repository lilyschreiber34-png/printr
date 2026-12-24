'use client';

// The frame around the maker's pages: a side list of where to go, which
// folds into a menu on a phone, and a way back to the shop.
import { ArrowLeft, Boxes, LayoutDashboard, LogOut, Menu, Package, Printer, Settings2, SlidersHorizontal, ShieldCheck, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';

/** A plain form, so it works before any script runs. The server sends people to the shop front. */
function SignOut() {
  return (
    <form action="/api/auth/logout" method="post">
      <button type="submit" className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-danger hover:bg-danger-soft">
        <LogOut className="h-5 w-5" />
        Sign out
      </button>
    </form>
  );
}

const PAGES = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/admin/orders', label: 'Orders', icon: Package },
  { href: '/admin/prints', label: 'Printing', icon: Printer },
  { href: '/admin/printers', label: 'Printers & profiles', icon: SlidersHorizontal },
  { href: '/admin/products', label: 'Products', icon: Boxes },
  { href: '/admin/settings', label: 'Shop settings', icon: Settings2 },
  { href: '/admin/security', label: 'Security', icon: ShieldCheck },
];

export function AdminShell({ name, children }: { name: string; children: ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => (href === '/admin' ? pathname === href : pathname === href || pathname.startsWith(href + '/'));

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  // Choosing a place also closes the drawer; the links do that themselves.
  const list = (
    <ul className="space-y-1">
      {PAGES.map((page) => (
        <li key={page.href}>
          <Link
            href={page.href}
            onClick={() => setOpen(false)}
            aria-current={active(page.href) ? 'page' : undefined}
            className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold no-underline transition ${
              active(page.href) ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-bg-soft hover:text-ink'
            }`}
          >
            <page.icon className="h-5 w-5 shrink-0" />
            {page.label}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* The maker's list of places. Fixed on a wide screen, a drawer on a narrow one. */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface px-3 py-5 lg:flex" aria-label="Maker pages">
        <div className="flex items-center gap-2 px-3">
          <Logo size={30} />
          <span className="rounded-full bg-carbon px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-paper">Maker</span>
        </div>
        <nav className="mt-6 flex-1">{list}</nav>
        <div className="space-y-2 border-t border-line pt-4">
          <Link href="/" className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-ink-soft no-underline hover:bg-bg-soft hover:text-ink">
            <ArrowLeft className="h-5 w-5" />
            Back to the shop
          </Link>
          <SignOut />
          <p className="truncate px-3 text-xs text-muted">{name}</p>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 lg:hidden">
          <div className="flex items-center gap-2">
            <Logo size={30} />
            <span className="rounded-full bg-carbon px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-paper">Maker</span>
          </div>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <button type="button" onClick={() => setOpen(true)} className="icon-btn" aria-label="Open the maker menu">
              <Menu className="h-6 w-6" />
            </button>
          </div>
        </header>

        {open && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-carbon/55 backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />
            <div role="dialog" aria-modal="true" aria-label="Maker menu" className="relative flex h-full w-72 flex-col bg-surface p-4 shadow-pop rise-in">
              <div className="flex items-center justify-between px-3">
                <span className="text-sm font-extrabold text-ink">Maker</span>
                <button type="button" onClick={() => setOpen(false)} className="icon-btn" aria-label="Close the menu">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="mt-4 flex-1">{list}</nav>
              <Link href="/" onClick={() => setOpen(false)} className="flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-bold text-ink-soft no-underline hover:bg-bg-soft">
                <ArrowLeft className="h-5 w-5" />
                Back to the shop
              </Link>
              <SignOut />
              <p className="truncate px-3 pt-2 text-xs text-muted">{name}</p>
            </div>
          </div>
        )}

        <main id="main" className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
