// The latest picture from a printer's camera, for the maker only. Never kept
// in a cache: the dashboard asks again every few seconds for a fresh one.
import { makerForApi, refuse } from '@/lib/admin';
import { fileBytes, fileMeta } from '@/lib/files';
import { printerById, snapshotOf } from '@/lib/printers';

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: Context) {
  const access = await makerForApi();
  if ('error' in access) return refuse(access);
  const { id } = await context.params;
  if (!(await printerById(id))) return new Response('Not found', { status: 404 });
  const snapshot = await snapshotOf(id);
  if (!snapshot) return new Response('No picture yet', { status: 404 });
  const [meta, bytes] = await Promise.all([fileMeta(snapshot.fileId), fileBytes(snapshot.fileId)]);
  if (!meta || !bytes) return new Response('No picture yet', { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { 'content-type': meta.mime, 'content-length': String(bytes.length), 'cache-control': 'no-store, max-age=0', 'x-picture-at': snapshot.at ?? '' },
  });
}
