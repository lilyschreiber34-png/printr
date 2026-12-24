// Time-based one-time codes (RFC 6238), as used by authenticator apps for the
// maker's second factor at sign-in. Pure code: works on the server and in tests.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Uint8Array | null {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '');
  if (!clean || [...clean].some((c) => !ALPHABET.includes(c))) return null;
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    value = (value << 5) | ALPHABET.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

async function hmacSha1(key: Uint8Array, message: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto.subtle;
  const cryptoKey = await subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  return new Uint8Array(await subtle.sign('HMAC', cryptoKey, message as BufferSource));
}

/** HMAC-based code for one counter value (RFC 4226). */
export async function hotp(key: Uint8Array, counter: number, digits = 6): Promise<string> {
  const message = new Uint8Array(8);
  // 64-bit big-endian counter.
  let remaining = counter;
  for (let i = 7; i >= 0; i--) {
    message[i] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  const digest = await hmacSha1(key, message);
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export const TOTP_STEP_SECONDS = 30;

/** The code an authenticator app shows right now for a base32 secret. */
export function totp(secret: string, atMs: number = Date.now(), digits = 6): Promise<string> {
  const key = base32Decode(secret);
  if (!key) return Promise.resolve('');
  return hotp(key, Math.floor(atMs / 1000 / TOTP_STEP_SECONDS), digits);
}

/**
 * True when the code is valid for the current time step, or for `window` steps
 * on either side (clocks drift, and a code typed at the end of its step is
 * still honest). Comparison is constant-time.
 */
export async function verifyTotp(
  secret: string,
  code: string,
  options: { window?: number; atMs?: number } = {},
): Promise<boolean> {
  const key = base32Decode(secret);
  const clean = code.replace(/\s+/g, '');
  if (!key || !/^\d{6}$/.test(clean)) return false;
  const window = options.window ?? 1;
  const atMs = options.atMs ?? Date.now();
  const counter = Math.floor(atMs / 1000 / TOTP_STEP_SECONDS);
  for (let offset = -window; offset <= window; offset++) {
    const expected = await hotp(key, counter + offset);
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ clean.charCodeAt(i);
    if (diff === 0) return true;
  }
  return false;
}

/** A new random shared secret, base32, for the maker to add to an authenticator app. */
export function generateSecret(bytes = 20): string {
  return base32Encode(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Groups a secret in fours so it can be typed by hand. */
export function formatSecret(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}

/** The link authenticator apps read from the setup QR code. */
export function otpauthUri(secret: string, account: string, issuer: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${TOTP_STEP_SECONDS}`;
}
