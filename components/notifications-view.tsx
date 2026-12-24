'use client';

// The list of everything a buyer has been told. Opening the page reads it:
// after a moment the unread marks go, here and on the bell.
import { Bell, CheckCheck, MessageSquare, Package, Printer } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Empty } from '@/components/ui';
import { api, timeAgo } from '@/lib/client';

interface Notice {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

const ICONS: Record<string, ReactNode> = {
  order: <Package className="h-5 w-5" />,
  message: <MessageSquare className="h-5 w-5" />,
  print: <Printer className="h-5 w-5" />,
  alert: <Bell className="h-5 w-5" />,
};

/** Only a path inside this site is followed; anything else is shown as plain text. */
const inside = (link: string | null) => (link && link.startsWith('/') && !link.startsWith('//') ? link : null);

export function NotificationsView({ initial }: { initial: Notice[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [problem, setProblem] = useState('');
  const unread = items.filter((item) => !item.readAt).length;

  // Reading them here is reading them everywhere: say so once the page has been seen.
  useEffect(() => {
    if (unread === 0) return;
    const timer = setTimeout(() => {
      api('/api/notifications/read', { body: { all: true } })
        .then(() => {
          setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
          router.refresh();
        })
        .catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
    // Only the first count matters: later ones come from this page itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{items.length === 0 ? '' : unread > 0 ? `${unread} unread. Opening this page marks them read.` : 'All read.'}</p>
        {unread > 0 && (
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              try {
                await api('/api/notifications/read', { body: { all: true } });
                setItems((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
                router.refresh();
              } catch {
                setProblem('They could not be marked read. Try again.');
              }
            }}
          >
            <CheckCheck className="h-4 w-4" />
            Mark all read
          </Button>
        )}
      </div>
      {problem && <Alert tone="danger">{problem}</Alert>}
      {items.length === 0 ? (
        <Empty icon="🔔" title="Nothing yet" action={<Button href="/shop">Browse the shop</Button>}>
          Order updates, the design and price being ready, shipping, and new messages all show up here.
        </Empty>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => {
            const to = inside(item.link);
            const body = (
              <>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.readAt ? 'bg-bg-soft text-muted' : 'bg-brand-soft text-brand'}`} aria-hidden="true">
                  {ICONS[item.kind] ?? ICONS.alert}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${item.readAt ? 'font-bold text-ink' : 'font-extrabold text-ink'}`}>{item.title}</span>
                  {item.body && <span className="mt-0.5 line-clamp-2 block text-sm leading-relaxed text-ink-soft">{item.body}</span>}
                  <span className="mt-0.5 block text-xs text-muted">{timeAgo(item.createdAt)}</span>
                </span>
                {!item.readAt && <span className="mt-4 h-2 w-2 shrink-0 rounded-full bg-iris-deep" aria-label="Unread" />}
              </>
            );
            return (
              <li key={item.id}>
                {to ? (
                  <Link href={to} className="card flex items-start gap-3 p-4 no-underline transition hover:-translate-y-0.5 hover:shadow-pop">
                    {body}
                  </Link>
                ) : (
                  <div className="card flex items-start gap-3 p-4">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
