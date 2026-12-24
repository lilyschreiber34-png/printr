'use client';

import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** The "menu" button on phones: the whole navigation in a panel that covers the screen. */
export function MobileMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <div className="relative md:hidden" ref={panel}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} className="icon-btn">
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </button>
      {open && <div className="fixed inset-0 -z-10 bg-carbon/55 backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />}
      {open && (
        <nav
          aria-label="Menu"
          className="fixed inset-x-3 top-[4.25rem] z-50 max-h-[calc(100dvh-5.5rem)] overflow-y-auto rounded-2xl bg-surface p-3 shadow-pop rise-in"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a, button')) setOpen(false);
          }}
        >
          <ul className="flex flex-col">{children}</ul>
        </nav>
      )}
    </div>
  );
}

export function MobileLink({ href, children, icon }: { href: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 rounded-xl px-3 py-3 text-base font-bold text-ink no-underline hover:bg-bg-soft">
        {icon && <span className="text-brand">{icon}</span>}
        {children}
      </Link>
    </li>
  );
}
