// While no email service is set up, every email the shop writes lands here,
// so sign-up, password reset and order updates can be read as a buyer would.
// Not part of a live shop: with email switched on, or in production, it is not there.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Empty, PageWidth } from '@/components/ui';
import { isMaker, getUser } from '@/lib/auth';
import { recentEmails } from '@/lib/email';
import { emailSendingEnabled, env } from '@/env';
import { timeAgo } from '@/lib/client';

export const metadata: Metadata = { title: 'Outbox', robots: { index: false } };

export default async function InboxPage() {
  const user = await getUser();
  if (env.isProd || emailSendingEnabled() || (user && !isMaker(user))) notFound();
  const emails = recentEmails();
  return (
    <PageWidth className="py-8 sm:py-12">
      <p className="text-sm font-extrabold uppercase tracking-wider text-muted">Only on this computer</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Emails the shop has written</h1>
      <p className="mt-1 max-w-2xl text-ink-soft">No email service is set up, so nothing is sent. Everything the shop would have emailed is kept here instead, newest first.</p>
      {emails.length === 0 ? (
        <div className="mt-8 max-w-xl">
          <Empty icon="✉️" title="Nothing sent yet" action={<Link href="/signup" className="inline-flex h-12 items-center rounded-xl bg-brand px-5 font-bold text-on-brand no-underline hover:bg-brand-hover">Create an account to see one</Link>}>
            Signing up, asking for a new password, placing an order and every update after that each send one.
          </Empty>
        </div>
      ) : (
        <ul className="mt-8 max-w-3xl divide-y divide-line">
          {emails.map((email) => (
            <li key={email.id}>
              <Link href={`/dev/inbox/${email.id}`} className="card my-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-extrabold text-ink">{email.subject}</span>
                  <span className="block truncate text-sm text-muted">to {email.to}</span>
                </span>
                <span className="text-xs text-muted">{timeAgo(email.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageWidth>
  );
}
