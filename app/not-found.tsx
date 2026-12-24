// A route that is not part of the shop at all. It sits outside the shop's
// frame, so the frame is added here.
import type { Metadata } from 'next';
import { NotFound } from '@/components/not-found';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';

export const metadata: Metadata = { title: 'Page not found' };

export default function GlobalNotFoundPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <NotFound />
      </main>
      <SiteFooter />
    </>
  );
}
