'use client';

// A row of filter chips. On a phone the row scrolls sideways, so the one that
// is selected is brought into view when the row appears.
import { useEffect, useRef, type ReactNode } from 'react';

export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);

  useEffect(() => {
    const chosen = row.current?.querySelector('[aria-pressed="true"]');
    // Nearest, vertically: the page itself must not jump.
    chosen?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, []);

  return (
    <nav ref={row} aria-label={label} className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
      {children}
    </nav>
  );
}
