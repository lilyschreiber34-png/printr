// Abuse-prevention helpers: client IP and a counting rate limit backed by the database.
import { headers as nextHeaders } from 'next/headers';
import { env } from '@/env';
import { getDb } from '@/db';
import { hmac, randomToken, tokenHash } from './crypto';

/**
 * Best-effort client IP. Behind Vercel (or any proxy that sets them), these
 * headers are set by the platform and can't be forged by the browser.
 */
export function clientIp(h: Headers): string | null {
  const read = (name: string) => h.get(name)?.split(',')[0]?.trim() || '';
  const candidates = [read('x-vercel-forwarded-for'), read('x-real-ip'), read('x-forwarded-for')];
  const ip = candidates.find(Boolean) ?? '';
  return normalizeIp(ip);
}

function normalizeIp(ip: string): string | null {
  if (!ip) return null;
  let value = ip.toLowerCase();
  // IPv4-mapped IPv6 (::ffff:1.2.3.4) -> 1.2.3.4
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) value = mapped[1];
  if (value === '::1') value = '127.0.0.1';
  const isV4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(value);
  const isV6 = value.includes(':') && /^[0-9a-f:.]+$/.test(value);
  return isV4 || isV6 ? value : null;
}

export interface Signals {
  ipHash: string | null;
  userAgent: string | null;
}

export function signalsFrom(ip: string | null, userAgent: string | null): Signals {
  const ua = userAgent?.slice(0, 300) || null;
  return { ipHash: ip ? hmac(env.signalSecret, 'ip|' + ip) : null, userAgent: ua };
}

/** Signals for the current request (server components/actions/route handlers). */
export async function requestSignals(): Promise<Signals> {
  const h = await nextHeaders();
  return signalsFrom(clientIp(h), h.get('user-agent'));
}

/**
 * Counting rate limit backed by the database. Returns false once `limit` hits
 * are used up inside the window.
 */
export async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query<{ count: number }>(
    `insert into rate_limits (key, count, window_start) values ($1, 1, now())
     on conflict (key) do update set
       count = case when rate_limits.window_start < now() - ($2::int * interval '1 second') then 1 else rate_limits.count + 1 end,
       window_start = case when rate_limits.window_start < now() - ($2::int * interval '1 second') then now() else rate_limits.window_start end
     returning count::int as count`,
    [key, windowSeconds],
  );
  // Housekeeping: old rows are useless once their window has passed.
  if (Math.random() < 0.02) {
    await db.query(`delete from rate_limits where window_start < now() - interval '1 day'`).catch(() => {});
  }
  return (rows[0]?.count ?? 0) <= limit;
}

export function limitKey(...parts: (string | null | undefined)[]): string {
  return parts.filter(Boolean).join('|');
}

/** Forget a counter, e.g. after a successful sign-in, so the next attempt starts clean. */
export async function clearRateLimit(key: string): Promise<void> {
  const db = await getDb();
  await db.query('delete from rate_limits where key = $1', [key]).catch(() => {});
}

export { randomToken, tokenHash };
