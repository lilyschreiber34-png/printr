// "I forgot my password": always answers the same way, so nobody can find out
// whether an address has an account.
import { userByEmail } from '@/lib/auth';
import { sendResetEmail } from '@/lib/accounts';
import { json, readJson, text } from '@/lib/api';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';
import { normalizeEmail } from '@/lib/validation';

export async function POST(request: Request) {
  const body = await readJson(request);
  const signals = await requestSignals();
  const email = normalizeEmail(text(body.email, 254));
  if (await rateLimit(limitKey('forgot', signals.ipHash ?? 'unknown'), 8, 3600)) {
    const user = await userByEmail(email);
    if (user && !user.bannedAt) await sendResetEmail(user);
  }
  return json({ ok: true });
}
