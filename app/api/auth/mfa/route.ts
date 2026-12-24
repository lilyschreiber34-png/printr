// The second step of signing in: a code from the authenticator app, or one of
// the one-time backup codes.
import { checkSecondFactor, completeSecondFactor, getSession, isMaker } from '@/lib/auth';
import { bad, json, readJson, text } from '@/lib/api';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return bad('Your session ran out. Sign in again.', 401);
  if (!session.mfaPending) return json({ ok: true, next: isMaker(session.user) ? '/admin' : '/' });

  const body = await readJson(request);
  const code = text(body.code, 24).trim();
  const signals = await requestSignals();
  if (!(await rateLimit(limitKey('mfa', session.user.id, signals.ipHash), 10, 600))) return bad('Too many wrong codes. Wait ten minutes and try again.', 429);
  if (code.length < 6) return bad('Enter the 6-digit code from your app.', 400, 'code');

  const result = await checkSecondFactor(session.user.id, code);
  if (result === 'invalid') return bad('That code is not right. Check the time on the phone with the app, or use a backup code.', 401, 'code');
  await completeSecondFactor();
  return json({ ok: true, backup: result === 'backup', next: isMaker(session.user) ? '/admin' : '/' });
}
