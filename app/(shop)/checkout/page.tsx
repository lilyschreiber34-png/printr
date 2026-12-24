// The last step before an order exists: the address, and the total as the server works it out.
import type { Metadata } from 'next';
import { CheckoutForm } from '@/components/checkout-form';
import { PageWidth } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { COUNTRIES } from '@/lib/orders';
import { demoPayments } from '@/lib/payments';
import { getSettings } from '@/lib/settings';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false } };

export default async function CheckoutPage() {
  const user = await requireUser('/checkout');
  const settings = await getSettings();
  return (
    <PageWidth className="py-8 sm:py-12">
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Checkout</h1>
      <CheckoutForm
        name={user.name}
        email={user.email}
        countries={COUNTRIES}
        leadDays={settings.leadDays}
        notice={settings.notice}
        setupFeeCents={settings.pricing.setupFeeCents}
        previewPayments={demoPayments()}
      />
    </PageWidth>
  );
}
