// One picture for the timelapse of a job, sent as the bytes of the picture.
// They belong to the buyer whose order is being printed: the buyer can watch
// their own print being made, and nobody else can.
import { type NextRequest } from 'next/server';
import { json, text } from '@/lib/api';
import { bridgeAuth, serves } from '@/lib/bridge';
import { checkFile, saveFile } from '@/lib/files';
import { isUuid } from '@/lib/ids';
import { addFrame, framesForJob, jobById } from '@/lib/jobs';
import { orderById } from '@/lib/orders';
import { printerById } from '@/lib/printers';
import { limitKey, rateLimit } from '@/lib/signals';

/** The most a job keeps: a long print every few seconds still comes to a few hundred. */
export const MOST_FRAMES = 600;
const MOST = 4 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const bridge = await bridgeAuth(request);
  if (!bridge) return json({ error: 'This bridge token is not accepted.' }, 401);
  const id = text(request.nextUrl.searchParams.get('job'), 40);
  const job = isUuid(id) ? await jobById(id) : null;
  if (!job) return json({ error: 'Unknown job.' }, 404);
  // Only the bridge that speaks for this job's printer may add to its timelapse.
  const printer = job.printerId ? await printerById(job.printerId) : null;
  if (!printer || !serves(printer, bridge)) return json({ error: 'This job is not on a printer of yours.' }, 403);
  if (Number(request.headers.get('content-length')) > MOST) return json({ error: 'That picture is too large.' }, 413);
  if (!(await rateLimit(limitKey('bridge-frame', bridge.id), 120, 60))) return json({ error: 'Too many pictures. Wait a moment.' }, 429);
  if ((await framesForJob(job.id)).length >= MOST_FRAMES) return json({ ok: true, kept: false, reason: 'This print already has its full timelapse.' });

  const bytes = new Uint8Array(await request.arrayBuffer());
  const check = checkFile('frame', 'frame.jpg', bytes);
  if (!check.ok) return json({ error: check.error }, 400);
  const order = job.orderId ? await orderById(job.orderId) : null;
  const file = await saveFile({ kind: 'frame', name: `print-${job.id.slice(0, 8)}-${Date.now()}.jpg`, bytes, ownerId: order?.buyerId ?? null });
  await addFrame(job.id, file.id);
  return json({ ok: true, kept: true });
}
