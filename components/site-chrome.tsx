// Header and footer for every page of the shop.
import { Bell, Info, LayoutGrid, LogOut, Package, Settings2, ShieldCheck, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { getSession, isMaker } from '@/lib/auth';
import { unreadCount } from '@/lib/notify';
import { env } from '@/env';
import { isValidEmail } from '@/lib/validation';
import { CartButton } from '@/components/cart';
import { DetailsMenu } from '@/components/details-menu';
import { Logo } from '@/components/logo';
import { MobileLink, MobileMenu } from '@/components/mobile-menu';
import { NotificationBell } from '@/components/notification-bell';
import { ThemeToggle } from '@/components/theme-toggle';
import { Avatar } from '@/components/ui';

const NAV = [
  { href: '/shop', label: 'Shop', icon: <LayoutGrid className="h-5 w-5" /> },
  { href: '/custom', label: 'Custom print', icon: <Sparkles className="h-5 w-5" /> },
  { href: '/how-it-works', label: 'How it works', icon: <Info className="h-5 w-5" /> },
  { href: '/rules', label: 'What we print', icon: <ShieldCheck className="h-5 w-5" /> },
];

export async function SiteHeader({ current }: { current?: string }) {
  const session = await getSession();
  // A session still waiting for the second factor is treated as signed out everywhere but the code page.
  const user = session && !session.mfaPending ? session.user : null;
  const unread = user ? await unreadCount(user.id) : 0;
  const maker = isMaker(user);

  return (
      <header className="sticky top-0 z-40 border-b border-line/80 bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-1 px-4 sm:px-6 lg:gap-2 lg:px-8">
        <Logo size={32} />
        <nav className="ml-5 hidden items-center gap-1 lg:flex" aria-label="Main">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`rounded-lg px-3 py-2 text-sm font-bold no-underline transition ${current === item.href ? 'bg-brand-soft text-brand' : 'text-ink-soft hover:bg-bg-soft hover:text-ink'}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          {user ? <NotificationBell initialUnread={unread} /> : null}
          <CartButton />
          {user ? (
            <DetailsMenu
              className="group relative hidden md:block"
              label="Account menu"
              summaryClass="flex cursor-pointer list-none items-center gap-2 rounded-xl border border-line bg-surface py-1 pl-1 pr-2 hover:border-brand"
              summary={
                <>
                  <Avatar name={user.name} size={34} tone={maker ? 'dark' : 'brand'} />
                  <span className="hidden max-w-[120px] truncate text-sm font-bold text-ink xl:block">{user.name.split(' ')[0]}</span>
                  <svg viewBox="0 0 12 8" className="h-2 w-3 text-muted group-open:rotate-180" aria-hidden="true">
                    <path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </>
              }
            >
              <div className="card absolute right-0 z-50 mt-2 w-60 origin-top-right p-2 shadow-pop">
                <p className="border-b border-line px-3 py-2">
                  <span className="block truncate font-extrabold text-ink">{user.name}</span>
                  <span className="block truncate text-xs text-muted">{user.email}</span>
                </p>
                <div className="flex flex-col">
                  <Link href="/orders" className="rounded-lg px-3 py-2.5 text-sm font-bold text-ink-soft no-underline hover:bg-bg-soft hover:text-ink">
                    Orders
                  </Link>
                  <Link href="/notifications" className="rounded-lg px-3 py-2.5 text-sm font-bold text-ink-soft no-underline hover:bg-bg-soft hover:text-ink">
                    Notifications
                  </Link>
                  <Link href="/settings" className="rounded-lg px-3 py-2.5 text-sm font-bold text-ink-soft no-underline hover:bg-bg-soft hover:text-ink">
                    Settings
                  </Link>
                  {maker && (
                    <Link href="/admin" className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold text-brand no-underline hover:bg-bg-soft">
                      <ShieldCheck className="h-4 w-4" /> Maker dashboard
                    </Link>
                  )}
                </div>
                <form action="/api/auth/logout" method="post" className="border-t border-line">
                  <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-bold text-danger hover:bg-danger-soft">
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </form>
              </div>
            </DetailsMenu>
          ) : (
            <div className="hidden items-center gap-2 md:flex">
              <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-bold text-ink-soft no-underline hover:bg-bg-soft hover:text-ink">
                Log in
              </Link>
              <Link href="/signup" className="inline-flex h-11 items-center rounded-full bg-carbon px-4 text-sm font-bold text-paper no-underline hover:bg-carbon-deep">
                Sign up
              </Link>
            </div>
          )}
          {/* On phones the whole menu lives behind this button. */}
          <MobileMenu>
            {NAV.map((item) => (
              <MobileLink key={item.href} href={item.href} icon={item.icon}>
                {item.label}
              </MobileLink>
            ))}
            <li className="my-2 border-t border-line" />
            {user ? (
              <>
                <MobileLink href="/orders" icon={<Package className="h-5 w-5" />}>Orders</MobileLink>
                <MobileLink href="/notifications" icon={<Bell className="h-5 w-5" />}>Notifications</MobileLink>
                <MobileLink href="/settings" icon={<Settings2 className="h-5 w-5" />}>Settings</MobileLink>
                {maker && <MobileLink href="/admin" icon={<ShieldCheck className="h-5 w-5" />}>Maker dashboard</MobileLink>}
                <li className="mt-2 px-3">
                  <form action="/api/auth/logout" method="post">
                    <button type="submit" className="flex w-full items-center justify-center gap-2 rounded-full border border-line-strong px-4 py-3 text-sm font-bold text-danger">
                      <LogOut className="h-4 w-4" /> Sign out
                    </button>
                  </form>
                </li>
              </>
            ) : (
              <>
                <MobileLink href="/login">Log in</MobileLink>
                <li className="mt-2 px-3">
                  <Link href="/signup" className="flex h-12 items-center justify-center rounded-full bg-carbon font-bold text-paper no-underline">
                    Sign up
                  </Link>
                </li>
              </>
            )}
          </MobileMenu>
        </div>
      </div>
    </header>
  );
}

/** The promise in one line across the top, like the sign over a shop door. Desktop only. */
export function AnnouncementBar() {
  return (
    <div className="hidden bg-carbon text-paper lg:block">
      <p className="mx-auto flex h-9 max-w-[1440px] items-center justify-center gap-3 px-8 text-xs font-semibold">
        <span>Instant estimates</span>
        <span className="text-iris-bright" aria-hidden="true">
          •
        </span>
        <span>Every model reviewed by a maker</span>
        <span className="text-iris-bright" aria-hidden="true">
          •
        </span>
        <span>Approve the design and price before you pay</span>
      </p>
    </div>
  );
}

export function SiteFooter() {
  // Only shown when it is a real address: the fallback is not one a person could write to.
  const email = isValidEmail(env.supportEmail) ? env.supportEmail : '';
  return (
    <footer className="footer-dark mt-16 border-t border-line">
      <div className="mx-auto grid max-w-[1440px] grid-cols-2 gap-x-6 gap-y-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr_1fr] lg:px-8">
        <div className="col-span-2 space-y-3 md:col-span-1">
          <Logo size={30} />
          <p className="max-w-sm text-sm leading-relaxed text-muted">Custom 3D printing with real measurements. Every model is reviewed and fixed by a maker before it prints, and you approve the design and the price before you pay.</p>
          {email && (
            <p className="text-xs text-muted">
              Questions? <a href={`mailto:${email}`} className="font-bold text-brand no-underline hover:underline">{email}</a>
            </p>
          )}
        </div>
        <FooterColumn
          title="Shop"
          links={[
            { href: '/shop', label: 'All products' },
            { href: '/shop?category=fun', label: 'Fun things' },
            { href: '/shop?category=part', label: 'Replacement parts' },
            { href: '/custom', label: 'Custom print' },
            { href: '/estimate', label: 'Instant estimate' },
          ]}
        />
        <FooterColumn
          title="Help"
          links={[
            { href: '/how-it-works', label: 'How it works' },
            { href: '/rules', label: 'What we print' },
            { href: '/refund-policy', label: 'Refund policy' },
            { href: '/faq', label: 'FAQ' },
          ]}
        />
        <FooterColumn
          title="Account"
          links={[
            { href: '/orders', label: 'Your orders' },
            { href: '/settings', label: 'Settings' },
            { href: '/terms', label: 'Terms' },
            { href: '/privacy', label: 'Privacy' },
          ]}
        />
      </div>
      <div className="border-t border-line py-5 text-center text-xs text-muted">
        © {new Date().getFullYear()} {env.appName}. Secure checkout by Stripe.
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-extrabold text-ink">{title}</h3>
      {/* The padding gives each link a target big enough for a thumb on a phone. */}
      <ul className="space-y-0.5">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="inline-flex min-h-9 items-center text-sm text-ink-soft no-underline hover:text-brand">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
