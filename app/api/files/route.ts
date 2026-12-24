// Uploads one small file in one request. Bigger ones travel in pieces
// through /api/files/chunk, which stays under every host's request limit.
import { getSession, isMaker } from '@/lib/auth';
import { bad, json } from '@/lib/api';
import { cleanFileName, saveFile, type FileKind } from '@/lib/files';

/** Above this the browser is told to send the file in pieces. */
const ONE_REQUEST_LIMIT = 3 * 1024 * 1024;

const BUYER_KINDS: FileKind[] = ['image', 'model', 'document'];

export async function POST(request: Request) {
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  if (!user) return bad('Sign in to upload a file.', 401);
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!form || !(file instanceof File)) return bad('No file arrived. Try again.');
  const kind = String(form.get('kind') || 'image') as FileKind;
  if (!(isMaker(user) ? [...BUYER_KINDS, 'gcode'] : BUYER_KINDS).includes(kind)) return bad('That kind of file cannot be uploaded here.', 400);
  if (file.size > ONE_REQUEST_LIMIT) return bad('That file is too large for one request. It is being sent in pieces.', 413);
  const meta = await saveFile({ kind, name: cleanFileName(file.name), bytes: new Uint8Array(await file.arrayBuffer()), uploaderId: user.id, ownerId: user.id });
  return json({ ok: true, file: { id: meta.id, name: meta.name, mime: meta.mime, size: meta.size, kind: meta.kind } });
}
