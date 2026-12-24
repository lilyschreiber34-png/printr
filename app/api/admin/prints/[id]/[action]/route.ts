// What the maker can do to a job: approve it, confirm the bed is clear and
// start it, pause, resume, cancel, or put a failed one back in the queue.
//
// A print never starts on one word. It takes two separate yeses from the maker:
// "approve", after looking at the job, and then "start", after looking at the
// bed. Neither can be given for the other, and the second checks the printer.
import { makerForApi, refuse } from '@/lib/admin';
import { bad, bool, json, readJson } from '@/lib/api';
import { approveJob, cancelJob, pauseJob, resumeJob, retryJob, startJob, type JobResult } from '@/lib/jobs';
import { isUuid } from '@/lib/ids';

type Context = { params: Promise<{ id: string; action: string }> };

const settled = (result: JobResult) => (result.ok ? json({ ok: true, job: result.job }) : bad(result.error, 400, result.field));

export async function POST(request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id, action } = await context.params;
  if (!isUuid(id)) return bad('That job is not there.', 404);
  const by = access.user.id;

  switch (action) {
    case 'approve':
      return settled(await approveJob(id, by));
    case 'start': {
      // The box on the page that says "I can see the bed is clear".
      if (!bool((await readJson(request)).bedClear)) return bad('Confirm that the print bed is clear before starting.', 400, 'bedClear');
      return settled(await startJob(id, by));
    }
    case 'pause':
      return settled(await pauseJob(id, by));
    case 'resume':
      return settled(await resumeJob(id, by));
    case 'cancel':
      return settled(await cancelJob(id, by));
    case 'retry':
      return settled(await retryJob(id, by));
    default:
      return bad('Unknown action.', 404);
  }
}
