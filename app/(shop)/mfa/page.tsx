// The second step of signing in, for an account with the second factor.
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm, AuthShell } from '@/components/auth-form';
import { getSession, getUser } from '@/lib/auth';
import { safeNextPath } from '@/lib/ids';

export const metadata: Metadata = { title: 'Two-step check', robots: { index: false } };

export default async function MfaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Where they were going before the code was asked for.
  const wanted = await searchParams;
  const next = safeNextPath(typeof wanted.next === 'string' ? wanted.next : '', '/orders', ['/login', '/signup', '/mfa']);
  const user = await getUser();
  // Fully signed in, or not signed in at all: nothing to do here either way.
  if (user) redirect(next);
  const session = await getSession();
  if (!session) redirect('/login');
  return (
    <AuthShell mode="mfa">
      <AuthForm mode="mfa" next={next} />
    </AuthShell>
  );
}
