// Everything a buyer has been told about their orders, newest first.
import type { Metadata } from 'next';
import { NotificationsView } from '@/components/notifications-view';
import { PageWidth } from '@/components/ui';
import { requireUser } from '@/lib/auth';
import { listNotifications } from '@/lib/notify';

export const metadata: Metadata = { title: 'Notifications', robots: { index: false } };

export default async function NotificationsPage() {
  const user = await requireUser('/notifications');
  const items = await listNotifications(user.id, 60);
  return (
    <PageWidth className="py-8 sm:py-12">
      <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Notifications</h1>
      <div className="mt-6 max-w-3xl">
        <NotificationsView
          initial={items.map((item) => ({ id: item.id, kind: item.kind, title: item.title, body: item.body, link: item.link, createdAt: item.createdAt, readAt: item.readAt }))}
        />
      </div>
    </PageWidth>
  );
}
