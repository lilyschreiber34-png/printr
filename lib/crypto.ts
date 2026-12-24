// Password hashing, one-time tokens, and the small amount of encryption used
// for secrets the app has to be able to read back (the two-factor secret).
import { createHmac, createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { promisify } from 'node:util';
import { env } from '@/env';

const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;

/** Random URL-safe token (the raw value is only ever shown to its owner). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** Only hashes of tokens are stored, so a database leak can't replay them. */
export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function hmac(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = (await scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  })) as Buffer;
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, n, r, p, salt, hash] = stored.split('$');
  if (algo !== 'scrypt' || !salt || !hash) return false;
  try {
    const expected = Buffer.from(hash, 'base64url');
    const key = (await scryptAsync(password.normalize('NFKC'), Buffer.from(salt, 'base64url'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    })) as Buffer;
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

// Not a real hash: only hashed against so unknown emails take as long as known ones.
export const DUMMY_PASSWORD_HASH = 'scrypt$16384$8$1$AAAA$AAAA';

// --- Encryption of secrets that must be read back -----------------------------

/** AES-256-GCM key, as raw bytes, derived from the app's secret so there is no extra setting. */
let cachedKey: Promise<Uint8Array> | null = null;
function storageKey(): Promise<Uint8Array> {
  // Derived once per process; if the setting ever changed, a restart picks it up.
  return (cachedKey ??= (async () => {
    const subtle = globalThis.crypto.subtle;
    const bytes = new TextEncoder();
    const material = await subtle.importKey('raw', bytes.encode(env.signalSecret) as BufferSource, 'HKDF', false, ['deriveBits']);
    // The bits come out as plain bytes, which are imported as a key for each use.
    return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: bytes.encode('printr/encryption/v1') as BufferSource, info: bytes.encode('storage') as BufferSource }, material, 256));
  })());
}

async function aesKey(): Promise<CryptoKey> {
  const raw = await storageKey();
  return globalThis.crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Encrypts a short secret. Output is four base64url parts joined by dots: version, iv, ciphertext, tag. */
export async function encryptText(plain: string): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sealed = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), Buffer.from(plain, 'utf8') as BufferSource);
  const bytes = Buffer.from(sealed);
  const tag = bytes.subarray(bytes.length - 16);
  const body = bytes.subarray(0, bytes.length - 16);
  return ['v1', Buffer.from(iv).toString('base64url'), body.toString('base64url'), tag.toString('base64url')].join('.');
}

/** Decrypts what encryptText wrote. Returns null for anything damaged or foreign. */
export async function decryptText(sealed: string): Promise<string | null> {
  const parts = sealed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const data = Buffer.concat([Buffer.from(parts[2], 'base64url'), Buffer.from(parts[3], 'base64url')]);
    const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(parts[1], 'base64url') as BufferSource }, await aesKey(), data as BufferSource);
    return Buffer.from(plain).toString('utf8');
  } catch {
    return null;
  }
}
