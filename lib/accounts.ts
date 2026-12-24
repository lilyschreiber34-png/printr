// Emails that carry a link the person has to click: confirming an address,
// and the one-time links themselves.
import { env } from '@/env';
import { issueToken, type User } from './auth';
import { resetPasswordEmail, sendEmail, verifyEmailEmail } from './email';

/** The "confirm this is your address" email. Sent again whenever it is asked for. */
export async function sendVerifyEmail(user: User): Promise<void> {
  if (user.emailVerifiedAt) return;
  const token = await issueToken(user.id, 'verify_email');
  await sendEmail(verifyEmailEmail(user.name, `${env.appUrl}/verify-email?token=${encodeURIComponent(token)}`)).catch((err) => console.error('[accounts] verify email failed', err));
}

/** The link for setting a new password. */
export async function sendResetEmail(user: User): Promise<void> {
  const token = await issueToken(user.id, 'reset_password');
  await sendEmail(resetPasswordEmail(user.name, `${env.appUrl}/reset-password?token=${encodeURIComponent(token)}`)).catch((err) => console.error('[accounts] reset email failed', err));
}
