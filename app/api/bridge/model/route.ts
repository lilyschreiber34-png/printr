// The model a job is to print, for the bridge that speaks for the job's
// printer. It fetches this when it carries out a start, and slices it there.
import { type NextRequest } from 'next/server';
import { fileBytes, fileMeta } from '@/lib/files';
import { bridgeAuth, serves } from '@/lib/bridge';
import { jobById } from '@/lib/jobs';
import { isUuid } from '@/lib/ids';
import { printerById } from '@/lib/printers';

export async function GET(request: NextRequest) {
  const bridge = await bridgeAuth(request);
  if (!bridge) return new Response('Not found', { status: 404 });
  const id = request.nextUrl.searchParams.get('job') ?? '';
  const job = isUuid(id) ? await jobById(id) : null;
  if (!job?.modelFileId) return new Response('Not found', { status: 404 });
  const printer = job.printerId ? await printerById(job.printerId) : null;
  if (!printer || !serves(printer, bridge)) return new Response('Not found', { status: 404 });
  const [meta, bytes] = await Promise.all([fileMeta(job.modelFileId), fileBytes(job.modelFileId)]);
  if (!meta || !bytes) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { 'content-type': meta.mime, 'content-length': String(bytes.length), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
