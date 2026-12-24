// IDs that are safe to create in the browser as well as on the server.

/** Random UUID (lower-case, v4). */
export function newId(): string {
  return crypto.randomUUID();
}

/** Short, readable id for things a person has to copy or match by eye (bridge tokens, printers). */
export function shortId(bytes = 6): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789'; // no i, l, o, 0, 1
  const bytes_ = crypto.getRandomValues(new Uint8Array(bytes));
  let out = '';
  for (const b of bytes_) out += alphabet[b % alphabet.length];
  return out;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for a well-formed UUID, so ids from a URL are never passed to the database unchecked. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Only follows paths inside the app, never `//evil.com` or absolute URLs. */
export function safeNextPath(value: string | null | undefined, fallback: string, forbidden: string[] = ['/login', '/signup']): string {
  if (value && value.startsWith('/') && !value.startsWith('//') && !forbidden.some((p) => value === p || value.startsWith(p + '?') || value.startsWith(p + '/'))) {
    return value;
  }
  return fallback;
}
