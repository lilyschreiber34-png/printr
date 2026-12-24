// Accounts: sessions, the maker's second factor, one-time links and the "who is signed in" helpers.
import { cache } from 'react';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { getDb, type Row } from '@/db';
import { env } from '@/env';
import { DUMMY_PASSWORD_HASH, decryptText, encryptText, hashPassword, randomToken, tokenHash, verifyPassword } from './crypto';
import type { Signals } from './signals';

export const SESSION_COOKIE = env.sessionCookie;

const SESSION_DAYS = 30;
/** A session waiting for the second factor closes on its own after this long. */
const PENDING_MINUTES = 10;
const REFRESH_EVERY_MINUTES = 10;
const BACKUP_CODE_COUNT = 10;

export type Role = 'buyer' | 'maker';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  emailVerifiedAt: string | null;
  emailNotifications: boolean;
  stripeCustomerId: string | null;
  bannedAt: string | null;
  /** True once an authenticator app has been confirmed for this account. */
  twoFactor: boolean;
  createdAt: string;
}

/** Who is signed in for this request. `mfaPending` means the password was right but the second factor is still owed. */
export interface Session {
  user: User;
  mfaPending: boolean;
}

const USER_COLS = ['id', 'email', 'name', 'role', 'email_verified_at', 'email_notifications', 'stripe_customer_id', 'banned_at', 'created_at'];
const TWO_FACTOR = (alias: string) => `exists(select 1 from user_2fa t where t.user_id = ${alias}.id and t.confirmed_at is not null) as two_factor`;
/** User columns for "select ... from users". */
const USER_COLUMNS = [...USER_COLS, TWO_FACTOR('users')].join(', ');
/** The same for a query where users has the alias "u". */
const USER_COLUMNS_U = [...USER_COLS.map((c) => 'u.' + c), TWO_FACTOR('u')].join(', ');

export function mapUser(row: Row): User {
  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role === 'maker' ? 'maker' : 'buyer',
    emailVerifiedAt: (row.email_verified_at as string | null) ?? null,
    emailNotifications: row.email_notifications !== false,
    stripeCustomerId: (row.stripe_customer_id as string | null) ?? null,
    bannedAt: (row.banned_at as string | null) ?? null,
    twoFactor: row.two_factor === true,
    createdAt: String(row.created_at),
  };
}

/** A maker is an account that runs the shop, and only while it is in good standing. */
export function isMaker(user: Pick<User, 'role' | 'bannedAt'> | null | undefined): boolean {
  return !!user && user.role === 'maker' && !user.bannedAt;
}

export async function userById(id: string): Promise<User | null> {
  const db = await getDb();
  const { rows } = await db.query(`select ${USER_COLUMNS} from users where id = $1`, [id]);
  return rows[0] ? mapUser(rows[0]) : null;
}

export async function userByEmail(email: string): Promise<User | null> {
  const db = await getDb();
  const { rows } = await db.query(`select ${USER_COLUMNS} from users where email = $1`, [email.trim().toLowerCase()]);
  return rows[0] ? mapUser(rows[0]) : null;
}

/** Every account that runs the shop: order updates and alerts go to all of them. */
export async function makers(): Promise<User[]> {
  const db = await getDb();
  const { rows } = await db.query(`select ${USER_COLUMNS} from users where role = 'maker' and banned_at is null order by created_at`);
  return rows.map(mapUser);
}

// --- Sessions ---------------------------------------------------------------

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.isProd,
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

/** Creates a session and returns the raw token to put in the cookie. */
export async function createSession(userId: string, signals: Signals, mfaPending = false): Promise<string> {
  const token = randomToken();
  const db = await getDb();
  await db.query(
    `insert into sessions (token_hash, user_id, expires_at, last_seen_at, ip_hash, user_agent, mfa_pending)
     values ($1, $2, now() + ($3::int * interval '1 minute'), now(), $4, $5, $6)`,
    [tokenHash(token), userId, mfaPending ? PENDING_MINUTES : SESSION_DAYS * 24 * 60, signals.ipHash, signals.userAgent, mfaPending],
  );
  return token;
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, cookieOptions(SESSION_DAYS * 24 * 60 * 60));
}

/** Logs someone in from a server action or route handler. */
export async function signInSession(userId: string, signals: Signals, mfaPending = false): Promise<void> {
  const token = await createSession(userId, signals, mfaPending);
  const store = await cookies();
  // A session waiting for the second factor should not outlive its short life in the browser either.
  store.set(SESSION_COOKIE, token, cookieOptions((mfaPending ? PENDING_MINUTES : SESSION_DAYS * 24 * 60) * 60));
}

/** Ends the second step: the current session is now a full one, good for the usual month. */
export async function completeSecondFactor(): Promise<void> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return;
  const db = await getDb();
  const hash = tokenHash(raw);
  await db.query(
    `update sessions set mfa_pending = false, expires_at = now() + ($2::int * interval '1 day') where token_hash = $1 and expires_at > now()`,
    [hash, SESSION_DAYS],
  );
  store.set(SESSION_COOKIE, raw, cookieOptions(SESSION_DAYS * 24 * 60 * 60));
}

export async function destroyCurrentSession(): Promise<void> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (raw) {
    const db = await getDb();
    await db.query('delete from sessions where token_hash = $1', [tokenHash(raw)]);
  }
  store.delete(SESSION_COOKIE);
}

export async function destroyAllSessions(userId: string, exceptTokenHash?: string): Promise<void> {
  const db = await getDb();
  if (exceptTokenHash) {
    await db.query('delete from sessions where user_id = $1 and token_hash <> $2', [userId, exceptTokenHash]);
  } else {
    await db.query('delete from sessions where user_id = $1', [userId]);
  }
}

/** How many devices are signed in to this account. */
export async function countSessions(userId: string): Promise<number> {
  const db = await getDb();
  const { rows } = await db.query<{ count: number }>(
    'select count(*)::int as count from sessions where user_id = $1 and expires_at > now() and not mfa_pending',
    [userId],
  );
  return rows[0]?.count ?? 0;
}

/** Raw session token of this request, or null. Used to keep this session when signing others out. */
export async function currentSessionTokenHash(): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  return raw ? tokenHash(raw) : null;
}

/** A device signed in to an account, as the owner sees it on the settings page. */
export interface Device {
  /** The start of the session's hashed token: enough to name it, not enough to use it. */
  id: string;
  createdAt: string;
  lastSeenAt: string | null;
  userAgent: string | null;
  current: boolean;
}

/** Every device currently signed in to an account, the one asking first. */
export async function listDevices(userId: string): Promise<Device[]> {
  const db = await getDb();
  const { rows } = await db.query(
    `select token_hash, created_at, last_seen_at, user_agent, $2 = token_hash as current
       from sessions where user_id = $1 and expires_at > now() and not mfa_pending
      order by current desc, last_seen_at desc nulls last`,
    [userId, await currentSessionTokenHash()],
  );
  return rows.map((row) => ({
    id: String(row.token_hash).slice(0, 12),
    createdAt: String(row.created_at),
    lastSeenAt: (row.last_seen_at as string | null) ?? null,
    userAgent: (row.user_agent as string | null) ?? null,
    current: row.current === true,
  }));
}

/** Signs out one device of an account, named by the start of its hashed token. Only its owner can. */
export async function destroyDevice(userId: string, id: string): Promise<void> {
  if (!/^[0-9a-f]{12}$/.test(id)) return;
  const db = await getDb();
  await db.query(`delete from sessions where user_id = $1 and token_hash like $2`, [userId, `${id}%`]);
}

/** "Chrome on Windows", "Safari on iPhone": what a browser calls itself, in a few words. */
export function describeDevice(userAgent: string | null): string {
  const ua = userAgent ?? '';
  const os = /iPhone|iPad|iPod/i.test(ua) ? 'iPhone' : /Android/i.test(ua) ? 'Android' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X|Macintosh/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : '';
  const browser = /Edg\//i.test(ua) ? 'Edge' : /OPR\//i.test(ua) ? 'Opera' : /Chrome\//i.test(ua) ? 'Chrome' : /Firefox\//i.test(ua) ? 'Firefox' : /Safari\//i.test(ua) ? 'Safari' : '';
  const name = [browser, os].filter(Boolean).join(' on ');
  return name || 'A browser';
}

/**
 * The signed-in account for this request, or null. Memoized so several server
 * components in one render share a single lookup.
 */
export const getSession = cache(async (): Promise<Session | null> => {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const db = await getDb();
  const { rows } = await db.query(
    `select ${USER_COLUMNS_U}, s.last_seen_at, s.mfa_pending from users u
       join sessions s on s.user_id = u.id
      where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(raw)],
  );
  const row = rows[0];
  if (!row) return null;
  const lastSeen = row.last_seen_at as string | null;
  const stale = !lastSeen || Date.now() - Date.parse(lastSeen) > REFRESH_EVERY_MINUTES * 60 * 1000;
  if (stale) {
    await db.query('update sessions set last_seen_at = now() where token_hash = $1', [tokenHash(raw)]);
  }
  return { user: mapUser(row), mfaPending: row.mfa_pending === true };
});

/** The signed-in account, or null. A session still waiting for the second factor reads as signed out. */
export const getUser = cache(async (): Promise<User | null> => {
  const session = await getSession();
  return session && !session.mfaPending ? session.user : null;
});

// --- Accounts ---------------------------------------------------------------

export type AccountResult = { ok: true; user: User } | { ok: false; error: string; field?: string };

export async function createAccount(input: {
  email: string;
  password: string;
  name: string;
  role?: Role;
  emailVerified?: boolean;
  signals: Signals;
}): Promise<AccountResult> {
  const db = await getDb();
  // A new account from the sign-up page is always a buyer, whatever address it
  // used. Nobody runs the shop just by typing the maker's address at sign-up:
  // that only comes with a confirmed address (see syncMakerRole). `role` is
  // for accounts made on the server itself, by the shop's own scripts.
  const role: Role = input.role ?? 'buyer';
  const id = crypto.randomUUID();
  try {
    await db.query(
      `insert into users (id, email, password_hash, name, role, email_verified_at)
       values ($1, $2, $3, $4, $5, case when $6::boolean then now() else null end)`,
      // Stored in lower case, so the same address cannot be two accounts whatever case was typed.
      [id, input.email.trim().toLowerCase(), await hashPassword(input.password), input.name.trim(), role, input.emailVerified ?? false],
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') return { ok: false, error: 'An account with this email already exists. Try logging in.', field: 'email' };
    throw err;
  }
  const user = await userById(id);
  return user ? { ok: true, user } : { ok: false, error: 'The account could not be created. Try again.' };
}

/** Returns the user when email + password match an account, else null. */
export async function checkCredentials(email: string, password: string): Promise<User | null> {
  const db = await getDb();
  const { rows } = await db.query(`select ${USER_COLUMNS}, password_hash from users where email = $1`, [email.trim().toLowerCase()]);
  const row = rows[0];
  const ok = row ? await verifyPassword(password, String(row.password_hash)) : (await verifyPassword(password, DUMMY_PASSWORD_HASH), false);
  return ok && row ? mapUser(row) : null;
}

/**
 * Makes an account on the maker list a maker, for those who signed up before
 * the list had them or whose address was only just confirmed. The address has
 * to be confirmed first: the maker's address is often public (it is the one
 * buyers write to), so typing it at sign-up must not be enough to run the shop.
 * Whoever receives the maker's mail can confirm it; nobody else can.
 */
export async function syncMakerRole(user: User): Promise<User> {
  const wanted: Role = user.emailVerifiedAt && env.makerEmails.has(user.email) ? 'maker' : user.role;
  if (wanted === user.role) return user;
  const db = await getDb();
  await db.query('update users set role = $2, updated_at = now() where id = $1', [user.id, wanted]);
  return { ...user, role: wanted };
}

// --- One-time links ---------------------------------------------------------

export type TokenPurpose = 'verify_email' | 'reset_password';

const TOKEN_TTL_MINUTES: Record<TokenPurpose, number> = {
  verify_email: 24 * 60,
  reset_password: 60,
};

/** Creates a link token and returns the raw value to embed in the URL. */
export async function issueToken(userId: string, purpose: TokenPurpose): Promise<string> {
  const raw = randomToken();
  const db = await getDb();
  await db.query(
    `insert into tokens (token_hash, user_id, purpose, expires_at)
     values ($1, $2, $3, now() + ($4::int * interval '1 minute'))`,
    [tokenHash(raw), userId, purpose, TOKEN_TTL_MINUTES[purpose]],
  );
  return raw;
}

/** Marks a token used and returns the account it was for, or null when invalid, expired or already used. */
export async function consumeToken(raw: string, purpose: TokenPurpose): Promise<User | null> {
  const db = await getDb();
  const { rows } = await db.query(
    `update tokens set used_at = now()
      where token_hash = $1 and purpose = $2 and used_at is null and expires_at > now()
      returning user_id`,
    [tokenHash(raw), purpose],
  );
  const userId = rows[0]?.user_id;
  return userId ? userById(String(userId)) : null;
}

/** True when a token of this kind was created recently (to throttle resends). */
export async function tokenIssuedRecently(userId: string, purpose: TokenPurpose, seconds: number): Promise<boolean> {
  const db = await getDb();
  const { rows } = await db.query(
    `select 1 from tokens where user_id = $1 and purpose = $2 and created_at > now() - ($3::int * interval '1 second') limit 1`,
    [userId, purpose, seconds],
  );
  return rows.length > 0;
}

// --- Profile ----------------------------------------------------------------

/** Marks the address as confirmed (safe to repeat) and returns the account. */
export async function markEmailVerified(userId: string): Promise<User | null> {
  const db = await getDb();
  await db.query('update users set email_verified_at = coalesce(email_verified_at, now()), updated_at = now() where id = $1', [userId]);
  return userById(userId);
}

export async function setEmailNotifications(userId: string, enabled: boolean): Promise<void> {
  const db = await getDb();
  await db.query('update users set email_notifications = $2, updated_at = now() where id = $1', [userId, enabled]);
}

export async function renameUser(userId: string, name: string): Promise<void> {
  const db = await getDb();
  await db.query('update users set name = $2, updated_at = now() where id = $1', [userId, name]);
}

export async function setPassword(userId: string, password: string): Promise<void> {
  const db = await getDb();
  await db.query('update users set password_hash = $2, updated_at = now() where id = $1', [userId, await hashPassword(password)]);
}

// --- Second factor (makers) ---------------------------------------------------

export interface TwoFactorSetup {
  secret: string;
  uri: string;
}

/** Starts (or restarts) setting up an authenticator app. The secret only becomes active once a code from it is confirmed. */
export async function startTwoFactorSetup(userId: string): Promise<TwoFactorSetup> {
  const { generateSecret, otpauthUri } = await import('./totp');
  const secret = generateSecret();
  const db = await getDb();
  await db.query(
    `insert into user_2fa (user_id, secret_enc, created_at) values ($1, $2, now())
     on conflict (user_id) do update set secret_enc = excluded.secret_enc, confirmed_at = null, created_at = now()`,
    [userId, await encryptText(secret)],
  );
  return { secret, uri: otpauthUri(secret, (await userById(userId))?.email ?? '', env.appName) };
}

/** Finishes the setup: the maker has entered a code from the app. Returns the one-time backup codes to write down. */
export async function confirmTwoFactorSetup(userId: string, code: string): Promise<{ ok: true; backupCodes: string[] } | { ok: false; error: string }> {
  const { verifyTotp } = await import('./totp');
  const db = await getDb();
  const { rows } = await db.query<{ secret_enc: string }>('select secret_enc from user_2fa where user_id = $1', [userId]);
  const secret = rows[0] ? await decryptText(rows[0].secret_enc) : null;
  if (!secret || !(await verifyTotp(secret, code))) return { ok: false, error: 'That code is not right. Check the time on the phone with the authenticator app and try the next code.' };
  // Ten codes of 80 random bits each, shown as five groups of four: 7f3a-09c1-...
  const codes = Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const hex = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => b.toString(16).padStart(2, '0')).join('');
    return hex.replace(/(.{4})/g, '$1-').replace(/-$/, '');
  });
  await db.tx(async (tx) => {
    await tx.query('delete from user_backup_codes where user_id = $1', [userId]);
    for (const c of codes) await tx.query('insert into user_backup_codes (user_id, code_hash) values ($1, $2)', [userId, tokenHash(c)]);
    await tx.query('update user_2fa set confirmed_at = now() where user_id = $1', [userId]);
  });
  return { ok: true, backupCodes: codes };
}

export type SecondFactorResult = 'ok' | 'backup' | 'invalid';

/** Checks the second factor at sign-in: a code from the app, or a backup code (each works once). */
export async function checkSecondFactor(userId: string, code: string): Promise<SecondFactorResult> {
  const { verifyTotp } = await import('./totp');
  const db = await getDb();
  const { rows } = await db.query<{ secret_enc: string }>('select secret_enc from user_2fa where user_id = $1 and confirmed_at is not null', [userId]);
  const secret = rows[0] ? await decryptText(rows[0].secret_enc) : null;
  if (!secret) return 'invalid';
  const clean = code.trim().toLowerCase().replace(/\s+/g, '');
  if (await verifyTotp(secret, clean)) return 'ok';
  const used = await db.query(
    `update user_backup_codes set used_at = now() where user_id = $1 and code_hash = $2 and used_at is null returning 1`,
    [userId, tokenHash(clean)],
  );
  return used.rows.length ? 'backup' : 'invalid';
}

/** Turns the second factor off. Only offered to a maker who is fully signed in. */
export async function disableTwoFactor(userId: string): Promise<void> {
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query('delete from user_2fa where user_id = $1', [userId]);
    await tx.query('delete from user_backup_codes where user_id = $1', [userId]);
  });
}

// --- Guards -----------------------------------------------------------------

/** For pages: redirects to the right place when someone isn't allowed in. */
export async function requireUser(next?: string): Promise<User> {
  const session = await getSession();
  if (!session) redirect('/login' + (next ? `?next=${encodeURIComponent(next)}` : ''));
  // The code page carries the wanted page on to where they were going.
  if (session.mfaPending) redirect('/mfa' + (next ? `?next=${encodeURIComponent(next)}` : ''));
  if (session.user.bannedAt) redirect('/banned');
  return session.user;
}

/**
 * For the maker's pages: a maker, fully signed in, with the second factor set
 * up. Until it is, the only page they reach is the one that sets it up.
 * Anyone else gets a page that is not there, the same as someone signed out.
 */
export async function requireMaker(next?: string): Promise<User> {
  const user = await requireUser(next);
  if (!isMaker(user)) notFound();
  if (!user.twoFactor) redirect('/admin/security?setup=required');
  return user;
}

/**
 * The title of a page only the maker may open. Anyone else is told the page is
 * not there, so they are not told its name either, not even in the browser tab.
 */
export async function makerTitle(title: string, extra: Metadata = {}): Promise<Metadata> {
  const user = await getUser();
  if (!isMaker(user)) return { title: 'Not found', robots: { index: false, follow: false } };
  return { title, ...extra };
}
