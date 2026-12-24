// Serves a file after checking who is allowed to see it. Pictures can be
// asked for smaller (?w=480), so a 12 MB phone photo is not sent to a chat window.
import sharp from 'sharp';
import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import { canReadFile, fileBytes, fileMeta } from '@/lib/files';
import { isUuid } from '@/lib/ids';

/** Smaller versions of pictures, kept in memory: the same thumbnail is asked for many times. */
const resized = new Map<string, Buffer>();
const MOST_KEPT = 240;

const INLINE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const session = await getSession();
  const user = session && !session.mfaPending ? session.user : null;
  const meta = isUuid(id) ? await fileMeta(id) : null;
  // Not allowed reads exactly like not there.
  if (!meta || !canReadFile(user, meta)) return new NextResponse('Not found', { status: 404 });

  const url = request.nextUrl;
  const width = Math.min(2000, Math.max(48, Number(url.searchParams.get('w')) || 0));
  const asPicture = INLINE_TYPES.includes(meta.mime);
  const etag = `"${meta.sha256 ?? meta.id}${asPicture && width ? `-w${width}` : ''}"`;
  const cache = asPicture && width ? 'private, max-age=31536000, immutable' : 'private, max-age=86400';
  const headers: Record<string, string> = { etag, 'cache-control': cache, 'x-content-type-options': 'nosniff' };
  if (request.headers.get('if-none-match') === etag) return new NextResponse(null, { status: 304, headers });

  const original = await fileBytes(meta.id);
  if (!original) return new NextResponse('Not found', { status: 404 });

  let body: Buffer;
  if (asPicture && width && meta.size > 60_000) {
    const key = `${meta.id}:${width}`;
    const hit = resized.get(key);
    if (hit) {
      // Most recently used last.
      resized.delete(key);
      resized.set(key, hit);
      body = hit;
    } else {
      try {
        // `.rotate()` reads the phone's "this way up" flag, so pictures do not arrive on their side.
        body = Buffer.from(await sharp(original).rotate().resize({ width, withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer());
      } catch {
        body = Buffer.from(original);
      }
      if (resized.size >= MOST_KEPT) resized.delete(resized.keys().next().value as string);
      resized.set(key, body);
    }
    headers['content-type'] = body[0] === 0xff ? 'image/jpeg' : meta.mime;
  } else {
    body = Buffer.from(original);
    headers['content-type'] = meta.mime;
  }
  // Pictures show in the page. Everything else is saved, never run: a model, a document or a print file.
  const inline = asPicture && url.searchParams.get('dl') !== '1';
  headers['content-disposition'] = `${inline ? 'inline' : 'attachment'}; filename="${meta.name.replace(/[^\w.\- ()[\]]+/g, '_')}"`;
  headers['content-length'] = String(body.length);
  return new NextResponse(new Uint8Array(body), { headers });
}
