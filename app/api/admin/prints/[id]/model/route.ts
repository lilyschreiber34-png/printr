// The model a job is to print, as a file for the maker to download and check
// or slice by hand. The bridge fetches the same file from /api/bridge/model.
import { makerForApi, refuse } from '@/lib/admin';
import { fileBytes, fileMeta } from '@/lib/files';
import { jobById } from '@/lib/jobs';
import { isUuid } from '@/lib/ids';

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  const job = isUuid(id) ? await jobById(id) : null;
  if (!job?.modelFileId) return new Response('Not found', { status: 404 });
  const [meta, bytes] = await Promise.all([fileMeta(job.modelFileId), fileBytes(job.modelFileId)]);
  if (!meta || !bytes) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      'content-type': meta.mime,
      'content-length': String(bytes.length),
      'content-disposition': `attachment; filename="${meta.name.replace(/[^\w.\- ()[\]]+/g, '_')}"`,
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });
}
