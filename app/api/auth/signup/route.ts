// Makes an account and signs it in. A new account is a buyer: the maker's
// address only counts once it has been confirmed (see the confirm-email page).
import { createAccount, signInSession } from '@/lib/auth';
import { sendVerifyEmail } from '@/lib/accounts';
import { bad, json, readJson, text } from '@/lib/api';
import { safeNextPath } from '@/lib/ids';
import { clearRateLimit, limitKey, rateLimit, requestSignals } from '@/lib/signals';
import { isValidEmail, nameProblem, normalizeEmail, passwordProblem } from '@/lib/validation';

export async function POST(request: Request) {
  const body = await readJson(request);
  const signals = await requestSignals();
  const key = limitKey('signup', signals.ipHash ?? 'unknown');
  if (!(await rateLimit(key, 6, 3600))) return bad('Too many accounts were made from this connection. Try again later.', 429);

  const name = text(body.name, 60).trim();
  const email = normalizeEmail(text(body.email, 254));
  const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
  const problem = nameProblem(name) ?? (!isValidEmail(email) ? 'Enter a real email address.' : null) ?? passwordProblem(password);
  if (problem) return bad(problem, 400, nameProblem(name) ? 'name' : isValidEmail(email) ? 'password' : 'email');

  const result = await createAccount({ email, password, name, signals });
  if (!result.ok) return bad(result.error, 400, result.field);
  await clearRateLimit(key);
  await signInSession(result.user.id, signals);
  await sendVerifyEmail(result.user);
  return json({ ok: true, next: safeNextPath(text(body.next, 300), '/') });
}
