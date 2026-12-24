import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm, AuthShell } from '@/components/auth-form';
import { getUser } from '@/lib/auth';
import { safeNextPath } from '@/lib/ids';

export const metadata: Metadata = { title: 'Create an account', robots: { index: false } };

export default async function SignupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const next = safeNextPath(typeof query.next === 'string' ? query.next : '', '/');
  if (await getUser()) redirect(next);
  return (
    <AuthShell mode="signup">
      <AuthForm mode="signup" next={next} />
    </AuthShell>
  );
}
