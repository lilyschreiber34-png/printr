// Sets a new password. The current one has to be given, and every other
// device is signed out, so a password that leaked somewhere stops working.
import { bad, json, readJson, text } from '@/lib/api';
import { checkCredentials, destroyAllSessions, getSession, currentSessionTokenHash, setPassword } from '@/lib/auth';
import { passwordChangedEmail, sendEmail } from '@/lib/email';
import { limitKey, rateLimit } from '@/lib/signals';
import { passwordProblem } from '@/lib/validation';

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  if (!(await rateLimit(limitKey('password-change', user.id), 10, 3600))) return bad('Too many tries. Wait a few minutes.', 429);
  const body = await readJson(request);
  const current = text(body.current, 128);
  const next = text(body.next, 128);
  if (!(await checkCredentials(user.email, current))) return bad('That is not the current password.', 400, 'current');
  const problem = passwordProblem(next);
  if (problem) return bad(problem, 400, 'next');
  if (current === next) return bad('That is already the password. Choose a different one.', 400, 'next');
  await setPassword(user.id, next);
  // This device stays signed in; every other one has to sign in again.
  await destroyAllSessions(user.id, (await currentSessionTokenHash()) ?? undefined);
  await sendEmail(passwordChangedEmail(user.name));
  return json({ ok: true });
}
