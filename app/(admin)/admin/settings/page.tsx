// The shop's prices, materials and switches.
import type { Metadata } from 'next';
import { AdminSettingsForm } from '@/components/admin-settings-form';
import { PageWidth } from '@/components/ui';
import { makerTitle, requireMaker } from '@/lib/auth';
import { getSettings } from '@/lib/settings';

// The title is the page's own for the maker. Anyone else is told the page is not there, and is not told its name.
export async function generateMetadata(): Promise<Metadata> {
  return makerTitle('Shop settings');
}

export default async function AdminSettingsPage() {
  await requireMaker('/admin/settings');
  const settings = await getSettings();
  return (
    <PageWidth>
      <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Shop settings</h1>
      <p className="mt-1 text-ink-soft">Prices, materials and how the shop behaves. Changes apply at once, everywhere.</p>
      <div className="mt-6 max-w-4xl">
        <AdminSettingsForm initial={settings} />
      </div>
    </PageWidth>
  );
}
