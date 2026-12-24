// Signs in with email and password. An account with the second factor set up
// gets a half-open session and is sent on to the code page.
import { checkCredentials, isMaker, signInSession, syncMakerRole } from '@/lib/auth';
import { bad, json, readJson, text } from '@/lib/api';
import { safeNextPath } from '@/lib/ids';
import { clearRateLimit, limitKey, rateLimit, requestSignals } from '@/lib/signals';
import { isValidEmail, normalizeEmail } from '@/lib/validation';

export async function POST(request: Request) {
  const body = await readJson(request);
  const signals = await requestSignals();
  const email = normalizeEmail(text(body.email, 254));
  const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
  const key = limitKey('login', signals.ipHash ?? 'unknown', email.toLowerCase());
  // Counted per address and per connection: guessing at one account or walking through many both run out.
  if (!(await rateLimit(key, 8, 600)) || !(await rateLimit(limitKey('login-ip', signals.ipHash ?? 'unknown'), 40, 600))) {
    return bad('Too many attempts. Wait a few minutes and try again.', 429);
  }
  if (!isValidEmail(email) || !password) return bad('Enter your email and password.', 400, 'email');

  const user = await checkCredentials(email, password);
  if (!user) return bad('That email and password do not match an account.', 401, 'password');
  const current = await syncMakerRole(user);
  await clearRateLimit(key);
  const secondFactor = !!current.twoFactor;
  await signInSession(current.id, signals, secondFactor);
  // A maker without the second factor has to set it up before anything else.
  const fallback = isMaker(current) ? '/admin' : '/';
  return json({ ok: true, mfa: secondFactor, next: secondFactor ? '/mfa' : safeNextPath(text(body.next, 300), fallback) });
}
