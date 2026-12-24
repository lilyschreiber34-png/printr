// Every page a visitor sees: the header, the page, the footer.
import { isMaker, getSession } from '@/lib/auth';
import { MobileTabs } from '@/components/mobile-tabs';
import { AnnouncementBar, SiteFooter, SiteHeader } from '@/components/site-chrome';

export default async function ShopLayout({ children }: { children: React.ReactNode }) {
  // The same lookup the header makes, so it costs nothing extra.
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  return (
    <div className={user ? 'pb-tabs' : undefined}>
      <AnnouncementBar />
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
      {user ? <MobileTabs maker={isMaker(user)} /> : null}
    </div>
  );
}
