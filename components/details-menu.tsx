'use client';

// The account menu: a plain <details>, closed again by a click anywhere else
// or by Escape, as anyone expects of a menu.
import { useEffect, useRef, type ReactNode } from 'react';

export function DetailsMenu({ className = '', label, summaryClass = '', summary, children }: { className?: string; label: string; summaryClass?: string; summary: ReactNode; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const elsewhere = (event: PointerEvent) => {
      const open = menu.current;
      if (open?.open && !open.contains(event.target as Node)) open.open = false;
    };
    const onKey = (event: KeyboardEvent) => {
      const open = menu.current;
      if (event.key !== 'Escape' || !open?.open) return;
      open.open = false;
      open.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', elsewhere);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', elsewhere);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <details ref={menu} className={className}>
      <summary className={summaryClass} aria-label={label}>{summary}</summary>
      {children}
    </details>
  );
}
