// Small input checks shared by the forms and the API.

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Plain, practical check: something@something.tld, no spaces, under 254 characters. */
export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/.test(value);
}

const COMMON_PASSWORDS = new Set([
  'password', 'password1', '12345678', '123456789', 'qwertyuiop', 'letmein1', 'iloveyou1', 'admin123', 'welcome1', 'printr123',
]);

/** What is wrong with a password, or null when it is acceptable. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (password.length > 128) return 'That password is too long (128 characters at most).';
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return 'That password is too easy to guess. Choose another one.';
  return null;
}

export function nameProblem(name: string): string | null {
  if (name.length < 2) return 'Enter your name.';
  if (name.length > 60) return 'Keep your name under 60 characters.';
  return null;
}

/** Reads a measurement: returns millimetres, or null when it is missing or not a number. */
export function parseLengthMm(value: string | number | null | undefined, unit: 'mm' | 'cm' | 'in' = 'mm'): number | null {
  if (value == null || value === '') return null;
  const n = Number(typeof value === 'number' ? value : String(value).replace(',', '.').trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  const mm = unit === 'mm' ? n : unit === 'cm' ? n * 10 : n * 25.4;
  return Math.round(mm * 1000) / 1000;
}

export function formatMm(mm: number, unit: 'mm' | 'cm' | 'in' = 'mm', digits = 2): string {
  const value = unit === 'mm' ? mm : unit === 'cm' ? mm / 10 : mm / 25.4;
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
}

/** Money in cents to what people read: 12.50, 1,240.00. */
export function formatMoney(cents: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(cents / 100);
}

/** A tracking number or order number to show, with the # and no decoration. */
export function formatOrderNumber(number: number): string {
  return '#' + number;
}

/** Rounds to whole cents, away from floating-point dust. */
export function roundCents(value: number): number {
  return Math.round(value);
}

/** Clamp helper that keeps numbers inside what a template allows. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Strips control characters and trims user text to a maximum length. */
export function cleanText(value: unknown, maxLength = 4000): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}
