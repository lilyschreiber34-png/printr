// Two-factor login for the maker. The only maker page that works before the
// second factor is set up: every other one sends the maker here first.
import type { Metadata } from 'next';
import { TwoFactorPanel } from '@/components/two-factor-panel';
import { Alert, PageWidth } from '@/components/ui';
import { requireUser } from '@/lib/auth';

export const metadata: Metadata = { title: 'Security' };

export default async function SecurityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser('/admin/security');
  const query = await searchParams;
  const required = query.setup === 'required' && !user.twoFactor;
  return (
    <PageWidth>
      <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Security</h1>
      <p className="mt-1 text-ink-soft">How the maker signs in, and how the shop&rsquo;s printers are reached.</p>
      {required && (
        <div className="mt-5">
          <Alert tone="warning" title="One more step before the dashboard">Set up two-factor login now. It takes a minute, and the rest of the maker pages open once it is done.</Alert>
        </div>
      )}
      <div className="mt-5 max-w-2xl space-y-5">
        <section>
          <h2 className="mb-3 text-xl font-extrabold text-ink">Two-factor login</h2>
          <TwoFactorPanel enabled={user.twoFactor} />
        </section>
        <section className="card space-y-2 p-5 sm:p-6">
          <h2 className="text-lg font-extrabold text-ink">How the printers are reached</h2>
          <p className="text-sm leading-relaxed text-ink-soft">The printers stay on the maker&rsquo;s own network and are never opened to the internet. A small program run on a computer next to them keeps a connection going out to this site, and only that program can start, pause or cancel a print. Its key is managed on the prints page.</p>
        </section>
      </div>
    </PageWidth>
  );
}
