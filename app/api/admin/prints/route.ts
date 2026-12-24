// Everything the print dashboard shows, in one answer it asks for every few
// seconds. The maker only, with the second factor: from here prints are started.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson } from '@/lib/api';
import { createJobs } from '@/lib/jobs';
import { printDashboard } from '@/lib/print-dashboard';

export async function GET(request: Request) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  return json(await printDashboard({ all: new URL(request.url).searchParams.get('all') === '1' }));
}

/** Puts a paid order in the queue: one job for each physical copy of everything in it. */
export async function POST(request: Request) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const made = await createJobs(await readJson(request), access.user.id);
  return made.ok ? json({ ok: true, jobs: made.jobs }, 201) : bad(made.error, 400, made.field);
}
