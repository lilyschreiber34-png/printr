// Sends the "confirm your address" email again.
import { getSession, tokenIssuedRecently } from '@/lib/auth';
import { sendVerifyEmail } from '@/lib/accounts';
import { json } from '@/lib/api';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';

export async function POST() {
  const session = await getSession();
  if (!session || session.mfaPending) return json({ ok: true, sent: false, reason: 'Sign in first.' });
  const signals = await requestSignals();
  const key = limitKey('resend', session.user.id, signals.ipHash);
  // A link that was made a minute ago still works; sending a pile of them helps nobody.
  if (!(await rateLimit(key, 3, 3600)) || (await tokenIssuedRecently(session.user.id, 'verify_email', 60))) {
    return json({ ok: true, sent: false, reason: 'It was sent a moment ago. Give it a minute.' });
  }
  await sendVerifyEmail(session.user);
  return json({ ok: true, sent: true });
}
