// The link in the "confirm your address" email lands here. Confirming the
// address is also what lets an account on the maker list run the shop.
import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, Button, PageWidth } from '@/components/ui';
import { consumeToken, isMaker, markEmailVerified, syncMakerRole } from '@/lib/auth';

export const metadata: Metadata = { title: 'Confirm your email', robots: { index: false, follow: false } };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const token = typeof query.token === 'string' ? query.token.slice(0, 120) : '';
  const user = token ? await consumeToken(token, 'verify_email') : null;
  const confirmed = user ? await markEmailVerified(user.id) : null;
  // Only now, with the address proved to be theirs, does the maker list apply.
  const verified = confirmed ? await syncMakerRole(confirmed) : null;
  const maker = isMaker(verified);
  return (
    <PageWidth className="py-14">
      <div className="mx-auto max-w-md">
        {verified ? (
          maker ? (
            <>
              <Alert tone="success" title="Your email is confirmed">
                {verified.email} is on the shop&rsquo;s maker list, so this account runs the shop: products, prices, orders and printers. There is one more step before the maker pages open.
              </Alert>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <Button href="/admin/security?setup=required" variant="primary">
                  Set up two-factor login
                </Button>
                <Button href="/" variant="secondary">
                  Back to the shop
                </Button>
              </div>
            </>
          ) : (
            <>
              <Alert tone="success" title="Your email is confirmed">
                Order updates and messages from the maker will now reach {verified.email}.
              </Alert>
              <div className="mt-5 grid gap-2 sm:grid-cols-2">
                <Button href="/orders" variant="primary">
                  Your orders
                </Button>
                <Button href="/" variant="secondary">
                  Back to the shop
                </Button>
              </div>
            </>
          )
        ) : (
          <>
            <Alert tone="warning" title="That link has been used or has expired">
              Sign in and ask for the email again from the settings page, or simply carry on: everything works before the address is confirmed too.
            </Alert>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <Button href="/orders" variant="secondary">
                Your orders
              </Button>
              <Button href="/" variant="secondary">
                Back to the shop
              </Button>
            </div>
            <p className="mt-4 text-center text-sm text-muted">
              <Link href="/settings" className="tap font-bold text-brand no-underline hover:underline">
                Settings
              </Link>{' '}
              has the button to send the email again.
            </p>
          </>
        )}
      </div>
    </PageWidth>
  );
}
