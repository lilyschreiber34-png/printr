// Uploaded and generated files: photos, models, print files, camera frames.
// They are stored in the database, which works the same on the built-in local
// database and on any hosted Postgres, and the app's own endpoint serves them
// after checking who is allowed to see them.
import { getDb, type Row } from '@/db';
import { looksLikeStl } from './cad/stl';
import { sha256Hex } from './crypto';
import type { User } from './auth';
import { isUuid } from './ids';

export type FileKind = 'image' | 'model' | 'gcode' | 'frame' | 'snapshot' | 'document' | 'video';

/** The most that is accepted for each kind of file, in bytes. */
export const FILE_LIMITS: Record<FileKind, number> = {
  image: 12 * 1024 * 1024,
  model: 120 * 1024 * 1024,
  gcode: 120 * 1024 * 1024,
  frame: 3 * 1024 * 1024,
  snapshot: 4 * 1024 * 1024,
  document: 20 * 1024 * 1024,
  video: 200 * 1024 * 1024,
};

/** Uploads travel in pieces this big: small enough for any host's request limit. */
export const CHUNK_BYTES = 3 * 1024 * 1024;

const MB = 1024 * 1024;

export interface FileMeta {
  id: string;
  uploaderId: string | null;
  ownerId: string | null;
  isPublic: boolean;
  kind: FileKind;
  name: string;
  mime: string;
  size: number;
  sha256: string | null;
  createdAt: string;
}

export interface FileInput {
  kind: FileKind;
  name: string;
  bytes: Uint8Array;
  uploaderId?: string | null;
  ownerId?: string | null;
  isPublic?: boolean;
}

export type FileCheck = { ok: true; mime: string } | { ok: false; error: string };

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((b, i) => bytes[i] === b);
const ascii = (bytes: Uint8Array, at: number, length: number) => String.fromCharCode(...bytes.subarray(at, at + length));

/** What kind of file this really is, judged by its first bytes, never by what the browser called it. */
export function checkFile(kind: FileKind, name: string, bytes: Uint8Array): FileCheck {
  if (!bytes.length) return { ok: false, error: 'The file is empty.' };
  if (bytes.length > FILE_LIMITS[kind]) return { ok: false, error: `That file is too large (${(bytes.length / MB).toFixed(0)} MB). The limit is ${FILE_LIMITS[kind] / MB} MB.` };
  const lower = name.toLowerCase();
  switch (kind) {
    case 'image':
    case 'frame':
    case 'snapshot': {
      if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { ok: true, mime: 'image/jpeg' };
      if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ok: true, mime: 'image/png' };
      if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return { ok: true, mime: 'image/webp' };
      return { ok: false, error: 'That is not a picture we can read. Use a JPG, PNG or WebP.' };
    }
    case 'model': {
      if (lower.endsWith('.stl') && looksLikeStl(bytes)) return { ok: true, mime: 'model/stl' };
      if (lower.endsWith('.3mf') && startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return { ok: true, mime: 'model/3mf' };
      if ((lower.endsWith('.step') || lower.endsWith('.stp')) && /^(\xef\xbb\xbf)?\s*ISO-10303-21;/.test(ascii(bytes, 0, 40))) return { ok: true, mime: 'model/step' };
      if (lower.endsWith('.stl') || lower.endsWith('.3mf') || lower.endsWith('.step') || lower.endsWith('.stp')) return { ok: false, error: 'That file looks damaged or is not a real STL, 3MF or STEP file.' };
      return { ok: false, error: 'Models must be STL, 3MF or STEP files.' };
    }
    case 'gcode': {
      if (!/\.(gcode|gco|g|nc)$/i.test(lower)) return { ok: false, error: 'Print files must be G-code (.gcode).' };
      // G-code is plain text. A NUL byte in the first kilobyte means it is something else.
      if (bytes.subarray(0, 1024).includes(0)) return { ok: false, error: 'That does not look like G-code.' };
      return { ok: true, mime: 'text/x.gcode' };
    }
    case 'document': {
      if (ascii(bytes, 0, 4) === '%PDF') return { ok: true, mime: 'application/pdf' };
      return { ok: false, error: 'Documents must be PDF files.' };
    }
    case 'video': {
      if (ascii(bytes, 4, 4) === 'ftyp') return { ok: true, mime: 'video/mp4' };
      return { ok: false, error: 'Videos must be MP4 files.' };
    }
    default:
      return { ok: false, error: 'Unknown file type.' };
  }
}

function mapFile(row: Row): FileMeta {
  return {
    id: String(row.id),
    uploaderId: (row.uploader_id as string | null) ?? null,
    ownerId: (row.owner_id as string | null) ?? null,
    isPublic: row.public === true,
    kind: String(row.kind) as FileKind,
    name: String(row.name),
    mime: String(row.mime),
    size: Number(row.size ?? 0),
    sha256: (row.sha256 as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

/** A file name with nothing dangerous in it. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, '_').replace(/^\.+/, '').slice(0, 120);
  return cleaned || 'file';
}

const META_COLUMNS = 'id, uploader_id, owner_id, public, kind, name, mime, size, sha256, created_at';

export async function saveFile(input: FileInput): Promise<FileMeta> {
  const check = checkFile(input.kind, input.name, input.bytes);
  if (!check.ok) throw new Error(check.error);
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.query(
    `insert into files (id, uploader_id, owner_id, public, kind, name, mime, size, sha256, content)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [id, input.uploaderId ?? null, input.ownerId ?? null, input.isPublic === true, input.kind, cleanFileName(input.name), check.mime, input.bytes.length, sha256Hex(input.bytes), Buffer.from(input.bytes)],
  );
  const meta = await fileMeta(id);
  return meta!;
}

/** Starts a large upload that will arrive in pieces. Nothing is readable until it is finished. */
export async function beginChunked(input: { kind: FileKind; name: string; totalSize: number; uploaderId?: string | null; ownerId?: string | null }): Promise<{ id: string; chunkBytes: number }> {
  if (input.totalSize > FILE_LIMITS[input.kind]) throw new Error(`That file is too large. The limit is ${FILE_LIMITS[input.kind] / MB} MB.`);
  const db = await getDb();
  const id = crypto.randomUUID();
  await db.query(
    `insert into files (id, uploader_id, owner_id, public, kind, name, mime, size, content)
     values ($1, $2, $3, false, $4, $5, 'application/octet-stream', 0, null)`,
    [id, input.uploaderId ?? null, input.ownerId ?? null, input.kind, cleanFileName(input.name)],
  );
  return { id, chunkBytes: CHUNK_BYTES };
}

export async function appendChunk(id: string, index: number, bytes: Uint8Array): Promise<void> {
  if (bytes.length > CHUNK_BYTES + 1024 * 1024) throw new Error('That piece is too large.');
  if (!Number.isInteger(index) || index < 0 || index > 200) throw new Error('Bad piece number.');
  const db = await getDb();
  await db.query(
    `insert into file_chunks (file_id, idx, content) values ($1, $2, $3)
     on conflict (file_id, idx) do update set content = excluded.content`,
    [id, index, Buffer.from(bytes)],
  );
}

/** Joins the pieces, checks the whole file and makes it readable. */
export async function finishChunked(id: string): Promise<FileMeta> {
  const db = await getDb();
  const meta = await fileMeta(id);
  if (!meta) throw new Error('That upload has expired. Start it again.');
  const { rows } = await db.query<{ idx: number; content: Uint8Array }>('select idx, content from file_chunks where file_id = $1 order by idx', [id]);
  if (!rows.length) throw new Error('No pieces arrived. Start the upload again.');
  const parts = rows.map((r) => new Uint8Array(r.content));
  const total = parts.reduce((s, p) => s + p.length, 0);
  const joined = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += part.length;
  }
  const check = checkFile(meta.kind, meta.name, joined);
  if (!check.ok) {
    await deleteFile(id);
    throw new Error(check.error);
  }
  await db.tx(async (tx) => {
    await tx.query('update files set content = $2, size = $3, mime = $4, sha256 = $5 where id = $1', [id, Buffer.from(joined), joined.length, check.mime, sha256Hex(joined)]);
    await tx.query('delete from file_chunks where file_id = $1', [id]);
  });
  return (await fileMeta(id))!;
}

export async function fileMeta(id: string): Promise<FileMeta | null> {
  const db = await getDb();
  const { rows } = await db.query(`select ${META_COLUMNS} from files where id = $1 and content is not null`, [id]);
  return rows[0] ? mapFile(rows[0]) : null;
}

/** Who started an upload, finished or not, so its pieces only ever come from them. Null when there is no such upload. */
export async function uploaderOf(id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const { rows } = await db.query<{ uploader_id: string | null }>('select uploader_id from files where id = $1', [id]);
  return rows[0]?.uploader_id ?? null;
}

export async function fileBytes(id: string): Promise<Uint8Array | null> {
  const db = await getDb();
  const { rows } = await db.query<{ content: Uint8Array }>('select content from files where id = $1', [id]);
  const content = rows[0]?.content;
  return content ? new Uint8Array(content) : null;
}

export async function deleteFile(id: string): Promise<void> {
  const db = await getDb();
  await db.query('delete from files where id = $1', [id]);
}

/** Pieces of a large upload that were never finished: forgotten after a day. */
export async function clearStaleUploads(): Promise<void> {
  const db = await getDb();
  await db.query(`delete from file_chunks where file_id in (select id from files where content is null and created_at < now() - interval '1 day')`).catch(() => {});
  await db.query(`delete from files where content is null and created_at < now() - interval '1 day'`).catch(() => {});
}

/**
 * Who may see a file: the maker, whoever uploaded it, the one customer it
 * belongs to, and everyone when it is marked public. Nothing else.
 */
export function canReadFile(user: Pick<User, 'id' | 'role' | 'bannedAt'> | null | undefined, file: FileMeta): boolean {
  if (file.isPublic) return true;
  if (!user || user.bannedAt) return false;
  if (user.role === 'maker') return true;
  return file.uploaderId === user.id || file.ownerId === user.id;
}

/** The app's own address for a file. `download` asks the browser to save it rather than show it. */
export function fileUrl(id: string, options: { download?: boolean; thumbnail?: boolean } = {}): string {
  const params = new URLSearchParams();
  if (options.download) params.set('dl', '1');
  if (options.thumbnail) params.set('w', '480');
  const query = params.toString();
  return `/api/files/${id}${query ? `?${query}` : ''}`;
}

