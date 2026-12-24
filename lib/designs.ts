// Versions of the model of a custom job: the draft made from what the buyer
// asked for, then whatever the maker fixes or replaces it with. Each version
// can be turned into the files a person keeps (STEP) or prints (STL, 3MF).

import { fromJson, getDb, jsonb, type Row, type Sql } from '@/db';
import { sitOnBed, type Mesh } from './cad/mesh';
import { buildPart, getTemplate, normalizeParams, scaleOf, type Params } from './cad/parts';
import { toStep } from './cad/step';
import { parseStl, toBinaryStl } from './cad/stl';
import { to3mf } from './cad/threeMf';
import { fileBytes, saveFile, type FileMeta } from './files';
import { isUuid, newId } from './ids';
import { colorById, isMaterialId, type MaterialId } from './materials';

export type DesignFileKind = 'stl' | '3mf' | 'step' | 'upload';

export interface DesignFile {
  kind: DesignFileKind;
  fileId: string;
  name: string;
  size: number;
}

export interface Design {
  id: string;
  orderId: string;
  version: number;
  /** 'buyer': the draft or a change the buyer asked for. 'maker': reviewed and fixed. */
  by: 'buyer' | 'maker';
  /** A parametric shape from lib/cad/parts, or null when the model is an uploaded file. */
  shape: string | null;
  params: Params;
  files: DesignFile[];
  note: string | null;
  createdAt: string;
}

export interface DesignInput {
  by: 'buyer' | 'maker';
  shape?: unknown;
  params?: unknown;
  /** Files uploaded in place of the parametric model. */
  uploads?: { fileId: string; name: string; size: number }[];
  note?: unknown;
}

export type ExportKind = 'stl' | '3mf' | 'step';

function mapDesign(row: Row): Design {
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    version: Number(row.version),
    by: row.by === 'maker' ? 'maker' : 'buyer',
    shape: typeof row.shape === 'string' ? row.shape : null,
    params: fromJson<Params>(row.params, {}),
    files: fromJson<DesignFile[]>(row.files, []),
    note: (row.note as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

/** The shape and numbers of a draft, or null when the buyer described the part without a model. */
export function cleanDesignInput(input: DesignInput): { shape: string | null; params: Params } {
  const template = typeof input.shape === 'string' ? getTemplate(input.shape) : null;
  if (!template) return { shape: null, params: {} };
  return { shape: template.id, params: normalizeParams(template, (input.params && typeof input.params === 'object' ? input.params : {}) as Record<string, unknown>) };
}

/** Adds the next version. Runs inside the caller's transaction when one is given. */
export async function insertDesign(sql: Sql, orderId: string, input: DesignInput): Promise<Design> {
  const id = newId();
  const { shape, params } = cleanDesignInput(input);
  const files: DesignFile[] = (Array.isArray(input.uploads) ? input.uploads : [])
    .filter((f) => f && isUuid(f.fileId))
    .slice(0, 4)
    .map((f) => ({ kind: 'upload' as const, fileId: f.fileId, name: String(f.name).slice(0, 120), size: Number(f.size) || 0 }));
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 2000) : null;
  const { rows } = await sql.query(
    `insert into designs (id, order_id, version, by, shape, params, files, note)
     values ($1, $2, (select coalesce(max(version), 0) + 1 from designs where order_id = $2), $3, $4, $5::jsonb, $6::jsonb, $7)
     returning *`,
    [id, orderId, input.by, shape, jsonb(params), jsonb(files), note || null],
  );
  return mapDesign(rows[0]!);
}

export async function addDesign(orderId: string, input: DesignInput): Promise<Design> {
  const db = await getDb();
  return db.tx((tx) => insertDesign(tx, orderId, input));
}

export async function listDesigns(orderId: string): Promise<Design[]> {
  const db = await getDb();
  const { rows } = await db.query('select * from designs where order_id = $1 order by version', [orderId]);
  return rows.map(mapDesign);
}

export async function getDesign(id: string): Promise<Design | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const { rows } = await db.query('select * from designs where id = $1', [id]);
  return rows[0] ? mapDesign(rows[0]) : null;
}

/** The solid of a parametric design, sitting on the print bed, at the overall size it was asked for. */
export function designMesh(design: Pick<Design, 'shape' | 'params'>): Mesh | null {
  const template = design.shape ? getTemplate(design.shape) : null;
  if (!template) return null;
  try {
    const params = normalizeParams(template, design.params);
    return sitOnBed(buildPart(template, params, scaleOf(params)));
  } catch {
    return null;
  }
}

/**
 * A mesh of the design whatever it is made of: the parametric model, or the
 * STL the maker uploaded in its place.
 */
export async function designSolid(design: Design): Promise<Mesh | null> {
  const parametric = designMesh(design);
  if (parametric) return parametric;
  for (const file of design.files) {
    if (file.kind !== 'upload' || !/\.stl$/i.test(file.name)) continue;
    const bytes = await fileBytes(file.fileId);
    if (!bytes) continue;
    try {
      const mesh = parseStl(bytes);
      if (mesh) return sitOnBed(mesh);
    } catch {
      /* not readable as STL: try the next file */
    }
  }
  return null;
}

export interface DesignExport {
  file: DesignFile;
  bytes: Uint8Array;
}

/**
 * The design as an STL, 3MF or STEP file. Made once, kept with the design,
 * and simply returned after that.
 */
export async function exportDesign(
  design: Design,
  kind: ExportKind,
  options: { ownerId: string | null; byUserId: string | null; color: string; material: MaterialId },
): Promise<DesignExport | null> {
  const name = `printr-order-${design.orderId.slice(0, 8)}-v${design.version}.${kind}`;
  const kept = design.files.find((f) => f.kind === kind);
  if (kept) {
    const bytes = await fileBytes(kept.fileId);
    // A file that has gone missing is made again rather than reported as missing.
    if (bytes) return { file: kept, bytes };
  }
  // An upload of the same kind needs no conversion.
  const sameKind = design.files.find((f) => f.kind === 'upload' && f.name.toLowerCase().endsWith(`.${kind}`));
  if (sameKind) {
    const bytes = await fileBytes(sameKind.fileId);
    if (bytes) {
      const file = { ...sameKind, kind, name };
      await remember(design, file);
      return { file, bytes };
    }
  }
  const mesh = await designSolid(design);
  if (!mesh) return null;
  const color = colorById(options.color);
  const bytes =
    kind === 'stl'
      ? toBinaryStl(mesh, name.replace(/\.stl$/, ''))
      : kind === '3mf'
        ? to3mf(mesh, { name: name.replace(/\.3mf$/, ''), material: isMaterialId(options.material) ? options.material : 'pla', color: color.hex })
        : new TextEncoder().encode(toStep(mesh, name.replace(/\.step$/, '')));
  const meta: FileMeta = await saveFile({ kind: 'model', name, bytes, uploaderId: options.byUserId, ownerId: options.ownerId });
  const file: DesignFile = { kind, fileId: meta.id, name, size: bytes.length };
  await remember(design, file);
  return { file, bytes };
}

async function remember(design: Design, file: DesignFile): Promise<void> {
  const files = [...design.files.filter((f) => f.kind !== file.kind), file];
  const db = await getDb();
  await db.query('update designs set files = $2::jsonb where id = $1', [design.id, jsonb(files)]);
  design.files = files;
}

/**
 * The mesh in the compact form the viewer loads: 12 bytes of header (magic,
 * vertex count, triangle count), then x,y,z floats, then three indices per
 * triangle.
 */
export function packMesh(mesh: Mesh): ArrayBuffer {
  const positions = mesh.positions;
  const indices = mesh.indices;
  const buffer = new ArrayBuffer(12 + positions.length * 4 + indices.length * 4);
  const view = new DataView(buffer);
  view.setUint32(0, 0x50524d31, true); // "PRM1"
  view.setUint32(4, positions.length / 3, true);
  view.setUint32(8, indices.length / 3, true);
  new Float32Array(buffer, 12, positions.length).set(positions);
  new Uint32Array(buffer, 12 + positions.length * 4, indices.length).set(indices);
  return buffer;
}
