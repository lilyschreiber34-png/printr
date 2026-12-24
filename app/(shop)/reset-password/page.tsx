// Setting a new password with the link from the email.
import type { Metadata } from 'next';
import { AuthForm, AuthShell } from '@/components/auth-form';
import { Alert, Button } from '@/components/ui';
import { isValidEmail } from '@/lib/validation';
import { env } from '@/env';

export const metadata: Metadata = { title: 'Set a new password', robots: { index: false } };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const token = typeof query.token === 'string' ? query.token.slice(0, 120) : '';
  if (!token) {
    return (
      <AuthShell mode="reset">
        <Alert tone="warning" title="That link is not complete">
          Ask for another one and open it straight from the email.{' '}
          {isValidEmail(env.supportEmail) ? `If it keeps happening, write to ${env.supportEmail}.` : ''}
        </Alert>
        <div className="mt-4">
          <Button href="/forgot-password" className="w-full">
            Ask for a new link
          </Button>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell mode="reset">
      <AuthForm mode="reset" token={token} />
    </AuthShell>
  );
}
