// The maker's second factor: start setting it up, confirm it with a code from
// the app (which hands over the backup codes), or turn it off.
import { checkCredentials, confirmTwoFactorSetup, disableTwoFactor, getSession, isMaker, startTwoFactorSetup } from '@/lib/auth';
import { bad, json, readJson, text } from '@/lib/api';
import { limitKey, rateLimit, requestSignals } from '@/lib/signals';

export async function POST(request: Request) {
  const session = await getSession();
  // Only a maker who is fully signed in gets near this; a half-open session is exactly what it protects.
  if (!session || session.mfaPending || !isMaker(session.user)) return bad('Not allowed.', 403);
  const body = await readJson(request);
  const step = text(body.step, 20) || 'setup';
  const signals = await requestSignals();
  if (!(await rateLimit(limitKey('2fa', session.user.id, signals.ipHash), 12, 600))) return bad('Too many attempts. Wait ten minutes.', 429);

  if (step === 'setup') {
    const setup = await startTwoFactorSetup(session.user.id);
    return json({ ok: true, secret: setup.secret, uri: setup.uri });
  }
  if (step === 'confirm') {
    const result = await confirmTwoFactorSetup(session.user.id, text(body.code, 24).trim());
    return result.ok ? json({ ok: true, backupCodes: result.backupCodes }) : bad(result.error, 400, 'code');
  }
  if (step === 'disable') {
    // Turning it off needs the password again, so a screen left open is not enough.
    const password = typeof body.password === 'string' ? body.password.slice(0, 128) : '';
    if (!(await checkCredentials(session.user.email, password))) return bad('Enter your password to turn the second factor off.', 401, 'password');
    await disableTwoFactor(session.user.id);
    return json({ ok: true });
  }
  return bad('Unknown step.', 400);
}
