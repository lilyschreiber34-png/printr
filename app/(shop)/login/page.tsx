import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm, AuthShell } from '@/components/auth-form';
import { getUser } from '@/lib/auth';
import { safeNextPath } from '@/lib/ids';

export const metadata: Metadata = { title: 'Log in', robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const wanted = typeof query.next === 'string' ? query.next : '';
  const next = safeNextPath(wanted, '/orders');
  // Already signed in: on to where they were going.
  if (await getUser()) redirect(next);
  const email = typeof query.email === 'string' ? query.email.slice(0, 254) : '';
  return (
    <AuthShell mode="login">
      <AuthForm mode="login" next={next} email={email} />
    </AuthShell>
  );
}
