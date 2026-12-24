// One job in the print queue: what it is, and the printer and profile it is to use.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, json, readJson } from '@/lib/api';
import { assignJob, framesForJob, jobById } from '@/lib/jobs';
import { isUuid } from '@/lib/ids';

type Context = { params: Promise<{ id: string }> };

/** The job with the pictures kept for its timelapse. */
export async function GET(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const job = isUuid(id) ? await jobById(id) : null;
  if (!job) return bad('That job is not there.', 404);
  const frames = (await framesForJob(job.id)).map((frame) => ({ idx: frame.idx, url: `/api/files/${frame.fileId}`, at: frame.capturedAt }));
  return json({ ok: true, job, frames });
}

/** Chooses or changes the printer and profile of a job that has not reached the printer yet. */
export async function PATCH(request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  if (!isUuid(id)) return bad('That job is not there.', 404);
  const result = await assignJob(id, await readJson(request), access.user.id);
  return result.ok ? json({ ok: true, job: result.job }) : bad(result.error, 400, result.field);
}
