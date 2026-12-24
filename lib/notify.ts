// Notifications: a line in the bell for the person it concerns, an email when
// they want email, and for print alerts a push to the maker's phone (ntfy).
import { getDb } from '@/db';
import { env } from '@/env';
import { makers, type User } from './auth';
import { sendEmail, type OutgoingEmail } from './email';

export interface Notice {
  kind: string;
  title: string;
  body?: string;
  link?: string;
  /** Sent as email too (when the person has not switched email off). */
  email?: Omit<OutgoingEmail, 'to'>;
}

/** Records a notification for one account and emails it when asked to. */
export async function notify(userId: string, notice: Notice): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into notifications (id, user_id, kind, title, body, link) values ($1, $2, $3, $4, $5, $6)`,
    [crypto.randomUUID(), userId, notice.kind.slice(0, 40), notice.title.slice(0, 200), notice.body?.slice(0, 1000) ?? null, notice.link ?? null],
  );
  if (notice.email) {
    const { rows } = await db.query<{ email: string; email_notifications: boolean }>(
      'select email, email_notifications from users where id = $1 and banned_at is null',
      [userId],
    );
    const who = rows[0];
    if (who?.email_notifications) {
      await sendEmail({ ...notice.email, to: who.email }).catch((err) => console.error('[notify] email failed', err));
    }
  }
}

/** Tells every maker's account, optionally by push to the phone as well. */
export async function notifyMakers(notice: Notice, options: { exceptUserId?: string; push?: { title?: string; priority?: 'default' | 'high' | 'urgent' } } = {}): Promise<void> {
  const list = await makers();
  for (const maker of list) {
    if (maker.id === options.exceptUserId) continue;
    await notify(maker.id, notice);
  }
  if (options.push) await pushAlert(options.push.title ?? notice.title, notice.body ?? notice.title, notice.link, options.push.priority ?? 'high');
}

/** A push notification to the maker's phone through ntfy (https://ntfy.sh), when a topic is set. */
export async function pushAlert(title: string, message: string, link?: string, priority: 'default' | 'high' | 'urgent' = 'high'): Promise<void> {
  if (!env.alertNtfyUrl) return;
  try {
    await fetch(env.alertNtfyUrl, {
      method: 'POST',
      body: message.slice(0, 4000),
      headers: {
        // Headers must be plain text; anything else is dropped rather than sent wrongly.
        Title: title.replace(/[^\x20-\x7e]/g, '').slice(0, 200),
        Priority: priority,
        Tags: priority === 'urgent' ? 'rotating_light,warning' : 'warning,printer',
        Click: link ?? `${env.appUrl}/admin/prints`,
      },
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.error('[notify] push alert failed', err);
  }
}

export async function unreadCount(userId: string): Promise<number> {
  const db = await getDb();
  const { rows } = await db.query<{ count: number }>('select count(*)::int as count from notifications where user_id = $1 and read_at is null', [userId]);
  return rows[0]?.count ?? 0;
}

export async function unreadFor(user: User | null): Promise<number> {
  if (!user || user.bannedAt) return 0;
  return unreadCount(user.id);
}

export interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  readAt: string | null;
}

export async function listNotifications(userId: string, limit = 40): Promise<NotificationRow[]> {
  const db = await getDb();
  const { rows } = await db.query(
    `select id, kind, title, body, link, created_at, read_at from notifications where user_id = $1 order by created_at desc limit $2`,
    [userId, limit],
  );
  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    title: String(r.title),
    body: (r.body as string | null) ?? null,
    link: (r.link as string | null) ?? null,
    createdAt: String(r.created_at),
    readAt: (r.read_at as string | null) ?? null,
  }));
}

export async function markAllRead(userId: string): Promise<void> {
  const db = await getDb();
  await db.query('update notifications set read_at = now() where user_id = $1 and read_at is null', [userId]);
}

export async function markRead(userId: string, id: string): Promise<void> {
  const db = await getDb();
  await db.query('update notifications set read_at = now() where user_id = $1 and id = $2 and read_at is null', [userId, id]);
}

/** Old read notifications are not worth keeping. */
export async function clearOldNotifications(): Promise<void> {
  const db = await getDb();
  await db.query(`delete from notifications where read_at is not null and created_at < now() - interval '90 days'`).catch(() => {});
}

