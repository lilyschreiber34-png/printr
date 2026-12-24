// The maker's pages. Signing in as a maker is checked here; the second factor
// is checked by each page except the one that sets it up.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin-shell';
import { isMaker, requireUser } from '@/lib/auth';

export const metadata: Metadata = { title: 'Maker', robots: { index: false, follow: false } };

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const user = await requireUser('/admin');
  // Not a maker: the same page as a link that leads nowhere.
  if (!isMaker(user)) notFound();
  return (
    <AdminShell name={user.name}>
      <div className="pb-24 lg:pb-0">{children}</div>
    </AdminShell>
  );
}
