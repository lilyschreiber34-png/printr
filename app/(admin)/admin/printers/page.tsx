// Printers, the bridge connections that speak for them, and the slicing
// profiles: what the maker sets up once, before the dashboard has anything to show.
import type { Metadata } from 'next';
import { Button, PageWidth } from '@/components/ui';
import { PrinterSetup } from '@/components/printer-setup';
import { ProfileEditor } from '@/components/profile-editor';
import { makerTitle, requireMaker } from '@/lib/auth';
import { env } from '@/env';
import { listProfiles } from '@/lib/profiles';
import { listBridgeTokens, listPrinters } from '@/lib/printers';

// The title is the page's own for the maker. Anyone else is told the page is not there, and is not told its name.
export async function generateMetadata(): Promise<Metadata> {
  return makerTitle('Printers & profiles', { robots: { index: false, follow: false } });
}

export default async function PrintersPage() {
  await requireMaker('/admin/printers');
  const [printers, bridges, profiles] = await Promise.all([listPrinters(), listBridgeTokens(), listProfiles()]);
  const online = printers.filter((p) => p.online).length;

  return (
    <PageWidth>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Printers &amp; profiles</h1>
          <p className="mt-1 text-sm text-muted">
            {printers.length === 0 ? 'No printers yet.' : `${online} of ${printers.length} printer${printers.length === 1 ? '' : 's'} answering · ${profiles.length} slicing profile${profiles.length === 1 ? '' : 's'}`}
          </p>
        </div>
        <Button href="/admin/prints" variant="secondary">
          Open the dashboard
        </Button>
      </header>
      <PrinterSetup initial={{ printers, bridges }} appUrl={env.appUrl} />
      <div className="mt-14 border-t border-line pt-10">
        <ProfileEditor initial={profiles} />
      </div>
    </PageWidth>
  );
}
