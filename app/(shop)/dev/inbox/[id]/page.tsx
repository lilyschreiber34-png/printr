// One email from the outbox, shown as the mailbox would show it.
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageWidth } from '@/components/ui';
import { isMaker, getUser } from '@/lib/auth';
import { emailById } from '@/lib/email';
import { emailSendingEnabled, env } from '@/env';

export const metadata: Metadata = { title: 'Email', robots: { index: false } };

export default async function EmailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (env.isProd || emailSendingEnabled() || (user && !isMaker(user))) notFound();
  const email = emailById(Number((await params).id));
  if (!email) notFound();
  return (
    <PageWidth className="py-8 sm:py-12">
      <Link href="/dev/inbox" className="text-sm font-bold text-brand underline">
        All emails
      </Link>
      <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">{email.subject}</h1>
      <dl className="mt-2 text-sm text-ink-soft">
        <div>
          <dt className="inline font-bold">To: </dt>
          <dd className="inline">{email.to}</dd>
        </div>
        <div>
          <dt className="inline font-bold">Written: </dt>
          <dd className="inline">{new Date(email.createdAt).toLocaleString('en-US')}</dd>
        </div>
      </dl>
      {/* Shown without scripts and without access to this site: an email is only ever a document. */}
      <iframe title="The email as it would arrive" sandbox="" srcDoc={email.html} className="mt-5 h-[36rem] w-full rounded-2xl border border-line bg-white" />
      <details className="card mt-4 p-4">
        <summary className="cursor-pointer text-sm font-bold text-ink">Plain-text version</summary>
        <pre className="mt-3 whitespace-pre-wrap font-mono text-xs leading-relaxed text-ink-soft">{email.text}</pre>
      </details>
    </PageWidth>
  );
}
