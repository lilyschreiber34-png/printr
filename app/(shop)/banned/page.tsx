// An account that has been closed off. The session is left alone here: a page
// cannot change cookies, and the button below signs out through the usual route.
import type { Metadata } from 'next';
import { Alert, Button } from '@/components/ui';
import { env } from '@/env';
import { isValidEmail } from '@/lib/validation';
import { PageWidth } from '@/components/ui';

export const metadata: Metadata = { title: 'Account unavailable', robots: { index: false } };

export default async function BannedPage() {
  return (
    <PageWidth className="py-14">
      <div className="mx-auto max-w-md space-y-5">
        <Alert tone="warning" title="This account is not available">
          {isValidEmail(env.supportEmail) ? `If you think this is a mistake, write to ${env.supportEmail} and it will be looked at.` : 'If you think this is a mistake, get in touch and it will be looked at.'}
        </Alert>
        <form action="/api/auth/logout" method="post">
          <Button type="submit" variant="secondary" className="w-full">
            Sign out
          </Button>
        </form>
      </div>
    </PageWidth>
  );
}
