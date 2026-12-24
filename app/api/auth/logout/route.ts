// Signs out. Reached by a plain form, so it answers with a redirect rather than JSON.
import { destroyCurrentSession } from '@/lib/auth';
import { env } from '@/env';
import { redirect } from 'next/navigation';

export async function POST() {
  await destroyCurrentSession();
  redirect(env.appUrl + '/');
}
