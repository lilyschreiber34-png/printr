// The instant estimate: what a shape would cost, before anyone asks for it.
import type { Metadata } from 'next';
import { EstimateTool } from '@/components/estimate-tool';
import { PageWidth } from '@/components/ui';
import { getSettings, offeredMaterials } from '@/lib/settings';

export const metadata: Metadata = { title: 'Instant estimate' };

export default async function EstimatePage() {
  const settings = await getSettings();
  return (
    <PageWidth className="py-8 sm:py-12">
      <header className="mb-6 max-w-3xl lg:mb-8">
        <p className="text-sm font-extrabold uppercase tracking-wider text-brand">Instant estimate</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl lg:text-5xl">What would it cost?</h1>
        <p className="mt-2 text-lg leading-relaxed text-ink-soft">Pick a shape close to what you need and change its measurements. The price follows as you go. Nothing is ordered and nothing is charged here.</p>
      </header>
      <EstimateTool
        rates={{ pricing: settings.pricing, pricePerGram: Object.fromEntries(settings.materials.map((m) => [m.id, m.pricePerGramCents])) }}
        materials={offeredMaterials(settings).map((m) => m.id)}
        leadDays={settings.leadDays}
      />
    </PageWidth>
  );
}
