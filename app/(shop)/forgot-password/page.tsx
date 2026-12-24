import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm, AuthShell } from '@/components/auth-form';
import { getUser } from '@/lib/auth';

export const metadata: Metadata = { title: 'Forgot your password', robots: { index: false } };

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  if (await getUser()) redirect('/settings');
  const email = typeof query.email === 'string' ? query.email.slice(0, 254) : '';
  return (
    <AuthShell mode="forgot">
      <AuthForm mode="forgot" email={email} />
    </AuthShell>
  );
}
