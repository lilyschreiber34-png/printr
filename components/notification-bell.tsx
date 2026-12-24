'use client';

import { Bell } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { NotificationRow } from '@/lib/notify';

/** The bell in the header: how many unread, the latest few on click, refreshed while the tab is open. */
export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const [unread, setUnread] = useState(initialUnread);
  const [items, setItems] = useState<NotificationRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  // Numbers change while the tab is open: check now and then, only while the tab is visible.
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible' || stopped) return;
      try {
        const res = await fetch('/api/notifications/count', { cache: 'no-store' });
        if (res.ok) setUnread(Number((await res.json()).count) || 0);
      } catch {
        /* offline for a moment: try again next time */
      }
    };
    const id = setInterval(tick, 30_000);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, []);

  // The list is asked for each time the panel opens, so what it shows is never long old.
  useEffect(() => {
    if (!open) return;
    let closed = false;
    void (async () => {
      try {
        const res = await fetch('/api/notifications/list', { cache: 'no-store' });
        if (closed) return;
        if (res.ok) setItems((await res.json()) as NotificationRow[]);
      } catch {
        if (!closed) setItems([]);
      }
    })();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onOutside = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onOutside);
    return () => {
      closed = true;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onOutside);
    };
  }, [open]);

  async function markAll() {
    setUnread(0);
    setItems((list) => (list ? list.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })) : []));
    await fetch('/api/notifications/read', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: true }) }).catch(() => {});
  }

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        className="icon-btn relative"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="tabular absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-iris-deep px-1 text-[11px] font-extrabold text-white ring-2 ring-bg" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" className="card fixed inset-x-3 top-[4.25rem] z-50 m-0 max-h-[70dvh] overflow-y-auto p-2 shadow-pop rise-in sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px]">
          <div className="flex items-center justify-between px-3 py-2">
            <p className="font-extrabold text-ink">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={markAll} className="cursor-pointer text-sm font-bold text-brand hover:underline">
                Mark all read
              </button>
            )}
          </div>
          {items === null ? (
            <p className="px-3 py-6 text-center text-sm text-muted">Loading…</p>
          ) : items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted">Nothing yet. Order updates and replies show up here.</p>
          ) : (
            <ul className="divide-y divide-line">
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.link ?? '/notifications'} onClick={() => setOpen(false)} className={`block rounded-xl px-3 py-2.5 no-underline hover:bg-bg-soft ${n.readAt ? 'opacity-70' : ''}`}>
                    <span className="flex items-start gap-2">
                      {!n.readAt && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-iris-deep" aria-label="Unread" />}
                      <span className="min-w-0">
                        <span className="block text-sm font-extrabold text-ink">{n.title}</span>
                        {n.body && <span className="line-clamp-2 block text-xs text-muted">{n.body}</span>}
                        <span className="mt-0.5 block text-[11px] text-muted">{timeAgo(n.createdAt)}</span>
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/notifications" onClick={() => setOpen(false)} className="mt-1 block rounded-xl px-3 py-2 text-center text-sm font-bold text-brand no-underline hover:bg-bg-soft">
            See everything
          </Link>
        </div>
      )}
    </div>
  );
}

function timeAgo(iso: string): string {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
