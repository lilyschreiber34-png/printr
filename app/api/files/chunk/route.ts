// A large upload in pieces: "begin" opens it, "append" adds piece after
// piece, "finish" checks the whole file and makes it readable.
import { getSession, isMaker } from '@/lib/auth';
import { bad, json, num, readJson, text } from '@/lib/api';
import { appendChunk, beginChunked, finishChunked, uploaderOf, type FileKind } from '@/lib/files';

const BUYER_KINDS: FileKind[] = ['image', 'model', 'document'];

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in to upload a file.', 401);
  const url = new URL(request.url);
  const action = text(url.searchParams.get('action'), 10) || 'append';

  if (action === 'begin') {
    const body = await readJson(request);
    const kind = text(body.kind, 10) as FileKind;
    const size = Math.round(num(body.size));
    if (!(isMaker(user) ? [...BUYER_KINDS, 'gcode'] : BUYER_KINDS).includes(kind)) return bad('That kind of file cannot be uploaded here.', 400);
    try {
      const begun = await beginChunked({ kind, name: text(body.name, 160) || 'file', totalSize: size, uploaderId: user.id, ownerId: user.id });
      return json({ ok: true, id: begun.id, chunkBytes: begun.chunkBytes });
    } catch (error) {
      return bad(error instanceof Error ? error.message : 'That file cannot be uploaded.');
    }
  }

  const id = text(url.searchParams.get('id'), 40);
  if ((await uploaderOf(id)) !== user.id) return bad('That upload is not yours. Start it again.', 403);

  if (action === 'append') {
    const index = Math.round(num(url.searchParams.get('index')));
    const bytes = new Uint8Array(await request.arrayBuffer());
    try {
      await appendChunk(id, index, bytes);
      return json({ ok: true, index });
    } catch (error) {
      return bad(error instanceof Error ? error.message : 'That piece could not be saved.');
    }
  }

  if (action === 'finish') {
    try {
      const meta = await finishChunked(id);
      return json({ ok: true, file: { id: meta.id, name: meta.name, mime: meta.mime, size: meta.size, kind: meta.kind } });
    } catch (error) {
      return bad(error instanceof Error ? error.message : 'The file could not be finished. Start it again.');
    }
  }
  return bad('Unknown step.', 400);
}
