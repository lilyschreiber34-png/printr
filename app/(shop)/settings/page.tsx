// The buyer's own settings: name, email, password, and the devices signed in.
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { DevicesForm, EmailForm, PasswordForm, ProfileForm } from '@/components/settings-forms';
import { Button, PageWidth } from '@/components/ui';
import { describeDevice, listDevices, requireUser } from '@/lib/auth';
import { isValidEmail } from '@/lib/validation';
import { env } from '@/env';

export const metadata: Metadata = { title: 'Settings', robots: { index: false } };

export default async function SettingsPage() {
  const user = await requireUser('/settings');
  const devices = (await listDevices(user.id)).map((device) => ({ id: device.id, name: describeDevice(device.userAgent), createdAt: device.createdAt, lastSeenAt: device.lastSeenAt, current: device.current }));

  return (
    <PageWidth className="py-8 sm:py-12">
      <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Settings</h1>
      <p className="mt-1 text-ink-soft">Your account, the way it reaches you, and where it is signed in.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
        <div className="space-y-6">
          <Section title="Profile">
            <ProfileForm name={user.name} initial={user.name} />
          </Section>
          <Section title="Email">
            <EmailForm email={user.email} verified={!!user.emailVerifiedAt} notifications={user.emailNotifications} />
            <p className="mt-3 text-xs leading-relaxed text-muted">
              To use a different address,{' '}
              {isValidEmail(env.supportEmail) ? (
                <>
                  write to <a href={`mailto:${env.supportEmail}`} className="font-bold text-brand underline">{env.supportEmail}</a>
                </>
              ) : (
                'get in touch'
              )}
              : orders are tied to the address they were placed with.
            </p>
          </Section>
          <Section title="Password">
            <PasswordForm />
          </Section>
          <Section title="Devices">
            <DevicesForm initial={devices} />
          </Section>
        </div>

        <aside className="space-y-4">
          <div className="card space-y-3 p-5">
            <h2 className="text-lg font-extrabold text-ink">Your account</h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Member since</dt>
                <dd className="font-bold text-ink">{new Date(user.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted">Role</dt>
                <dd className="font-bold text-ink">{user.role === 'maker' ? 'Maker' : 'Buyer'}</dd>
              </div>
            </dl>
            <Link href="/orders" className="block py-2 text-sm font-bold text-brand underline">
              Your orders
            </Link>
          </div>
          {user.role === 'maker' && (
            <div className="card space-y-3 border-brand/30 bg-brand-soft p-5">
              <h2 className="text-lg font-extrabold text-ink">Maker tools</h2>
              <p className="text-sm leading-relaxed text-ink-soft">Orders, printers, the print queue and the shop&rsquo;s prices and products.</p>
              <div className="flex flex-wrap gap-2">
                <Button href="/admin" variant="dark" size="sm">
                  Open the dashboard
                </Button>
                <Button href="/admin/security" variant="secondary" size="sm">
                  Two-factor login
                </Button>
              </div>
            </div>
          )}
          <div className="card space-y-3 p-5">
            <h2 className="text-lg font-extrabold text-ink">Help</h2>
            <ul className="space-y-1.5 text-sm">
              <li>
                <Link href="/how-it-works" className="font-bold text-brand underline">
                  How it works
                </Link>
              </li>
              <li>
                <Link href="/faq" className="font-bold text-brand underline">
                  Questions
                </Link>
              </li>
              <li>
                <Link href="/refund-policy" className="font-bold text-brand underline">
                  Refund policy
                </Link>
              </li>
            </ul>
          </div>
        </aside>
      </div>
    </PageWidth>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="mb-4 text-xl font-extrabold text-ink">{title}</h2>
      {children}
    </section>
  );
}
