// Sets a new password with the link from the "forgot" email, and signs out
// every other device.
import { consumeToken, destroyAllSessions, setPassword } from '@/lib/auth';
import { bad, json, readJson, text } from '@/lib/api';
import { passwordChangedEmail, sendEmail } from '@/lib/email';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';
import { passwordProblem } from '@/lib/validation';

export async function POST(request: Request) {
  const body = await readJson(request);
  const token = text(body.token, 120).trim();
  const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
  const signals = await requestSignals();
  if (!(await rateLimit(limitKey('reset', signals.ipHash ?? 'unknown'), 10, 3600))) return bad('Too many attempts. Try again later.', 429);
  const problem = passwordProblem(password);
  if (problem) return bad(problem, 400, 'password');

  const user = token ? await consumeToken(token, 'reset_password') : null;
  if (!user) return bad('That link has been used or has expired. Ask for a new one.', 400, 'token');
  await setPassword(user.id, password);
  await destroyAllSessions(user.id);
  await sendEmail({ ...passwordChangedEmail(user.name), to: user.email }).catch((err) => console.error('[reset] email failed', err));
  return json({ ok: true });
}
