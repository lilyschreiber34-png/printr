// The row of tabs at the bottom of the screen on phones, so the five places
// people go most are under a thumb without opening the menu.
'use client';

import { Inbox, LayoutGrid, Package, Settings2, ShieldCheck, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const BUYER_TABS = [
  { href: '/shop', label: 'Shop', icon: LayoutGrid },
  { href: '/custom', label: 'Custom', icon: Sparkles },
  { href: '/orders', label: 'Orders', icon: Package },
  { href: '/notifications', label: 'Inbox', icon: Inbox },
  { href: '/settings', label: 'Account', icon: Settings2 },
];

/** Makers would rather have their printers one tap away than a second link to the inbox. */
const MAKER_TABS = [...BUYER_TABS.slice(0, 3), { href: '/admin', label: 'Prints', icon: ShieldCheck }, BUYER_TABS[4]!];

export function MobileTabs({ maker = false }: { maker?: boolean }) {
  const pathname = usePathname();
  const tabs = maker ? MAKER_TABS : BUYER_TABS;
  return (
    <nav
      aria-label="Shortcuts"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md md:hidden"
    >
      <ul className="flex">
        {tabs.map((tab) => {
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
          return (
            <li key={tab.href} className="flex-1">
              <Link
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={`flex h-[4.25rem] flex-col items-center justify-center gap-1 text-[11px] font-bold no-underline ${active ? 'text-brand' : 'text-muted'}`}
              >
                <tab.icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
