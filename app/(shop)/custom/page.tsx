// Asking for something custom: what it is, photos, real measurements, a first
// model, and what it comes to. Open to everyone; sending it needs an account.
import type { Metadata } from 'next';
import { CustomWizard } from '@/components/custom-wizard';
import { PageWidth } from '@/components/ui';
import { getUser } from '@/lib/auth';
import { HEAT_OPTIONS, LOAD_OPTIONS, PHOTO_ANGLES } from '@/lib/orders';
import { getSettings, offeredMaterials } from '@/lib/settings';

export const metadata: Metadata = { title: 'Custom print' };

export default async function CustomPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const user = await getUser();
  const settings = await getSettings();
  return (
    <PageWidth className="py-8 sm:py-12">
      <header className="mb-6 max-w-3xl lg:mb-8">
        <p className="text-sm font-extrabold uppercase tracking-wider text-brand">Image to CAD</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl">Tell us what you need</h1>
        <p className="mt-2 text-lg leading-relaxed text-ink-soft">
          Send photos and real measurements. A maker models it, you turn the draft and approve the design and the price, and only then is it printed.
        </p>
      </header>
      <CustomWizard
        initialType={query.type === 'fun' ? 'fun' : 'part'}
        initialShape={typeof query.shape === 'string' ? query.shape.slice(0, 40) : undefined}
        rates={{ pricing: settings.pricing, pricePerGram: Object.fromEntries(settings.materials.map((m) => [m.id, m.pricePerGramCents])) }}
        materials={offeredMaterials(settings).map((m) => m.id)}
        angles={PHOTO_ANGLES}
        heatOptions={HEAT_OPTIONS}
        loadOptions={LOAD_OPTIONS}
        open={settings.customRequestsOpen}
        leadDays={settings.leadDays}
        signedIn={!!user && !user.bannedAt}
      />
    </PageWidth>
  );
}
