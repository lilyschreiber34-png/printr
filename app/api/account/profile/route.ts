// Changes the name shown on orders and in messages.
import { json, bad, readJson, text } from '@/lib/api';
import { getSession, renameUser } from '@/lib/auth';
import { nameProblem } from '@/lib/validation';

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in first.', 401);
  const body = await readJson(request);
  const name = text(body.name, 60).trim().replace(/\s+/g, ' ');
  const problem = nameProblem(name);
  if (problem) return bad(problem, 400, 'name');
  await renameUser(user.id, name);
  return json({ ok: true, name });
}
