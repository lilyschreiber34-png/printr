// The print dashboard: the printers with what they are doing, the queue, and
// the alerts. Starting a print needs the second factor; `requireMaker` sends a
// maker who has not set it up yet to do that first.
import type { Metadata } from 'next';
import { PrintDashboard } from '@/components/print-dashboard';
import { Button, PageWidth } from '@/components/ui';
import { makerTitle, requireMaker } from '@/lib/auth';
import { printDashboard } from '@/lib/print-dashboard';

// The title is the page's own for the maker. Anyone else is told the page is not there, and is not told its name.
export async function generateMetadata(): Promise<Metadata> {
  return makerTitle('Printing', { robots: { index: false, follow: false } });
}

export default async function PrintsPage() {
  await requireMaker('/admin/prints');
  const data = await printDashboard();
  const online = data.printers.filter((p) => p.online).length;
  const open = data.alerts.filter((a) => !a.resolvedAt).length;
  const waiting = data.jobs.filter((j) => ['pending', 'approved'].includes(j.status)).length;

  return (
    <PageWidth>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Printing</h1>
          <p className="mt-1 text-sm text-muted">
            {data.printers.length === 0
              ? 'No printers yet.'
              : `${online} of ${data.printers.length} printer${data.printers.length === 1 ? '' : 's'} answering · ${waiting} job${waiting === 1 ? '' : 's'} waiting for you${open ? ` · ${open} alert${open === 1 ? '' : 's'}` : ''}`}
          </p>
        </div>
        <Button href="/admin/printers" variant="secondary">
          Printers &amp; profiles
        </Button>
      </header>
      <PrintDashboard initial={data} />
    </PageWidth>
  );
}
