// Printers as the shop knows them: a name, what they are, and what the bridge
// last said about them. The shop never talks to a printer itself; see bridge/.
import { fromJson, getDb, jsonb, type Row } from '@/db';
import { makerAlertEmail } from './email';
import { tokenHash, randomToken } from './crypto';
import { newId, shortId } from './ids';
import { notifyMakers } from './notify';
import type { Check, Failure } from './orders';
import { ALERT_LABEL, PRINTER_KIND_LABEL, PRINTER_STATE_LABEL, type AlertKind, type AlertSeverity, type PrinterKind, type PrinterState } from './printing-shared';

// The names and kinds live in printing-shared.ts, where the browser can read them too.
export { ALERT_LABEL, PRINTER_KIND_LABEL, PRINTER_STATE_LABEL };
export type { AlertKind, AlertSeverity, PrinterKind, PrinterState };

/** What the bridge last reported, after being brought to one shape whatever the printer's software. */
export interface PrinterDetail {
  nozzleC?: number | null;
  nozzleTargetC?: number | null;
  bedC?: number | null;
  bedTargetC?: number | null;
  chamberC?: number | null;
  /** 0 to 100. */
  progress?: number;
  layer?: number | null;
  totalLayers?: number | null;
  etaSeconds?: number | null;
  elapsedSeconds?: number | null;
  file?: string | null;
  message?: string | null;
  error?: string | null;
  /** Kept for the stalled alert: the progress last moved at this time. */
  progressAt?: string;
  lastProgress?: number;
}

export interface Printer {
  id: string;
  name: string;
  kind: PrinterKind;
  model: string | null;
  bedMm: { x: number; y: number; z: number };
  nozzleMm: number;
  /** Material ids the maker says this printer is set up for. */
  materials: string[];
  state: PrinterState;
  detail: PrinterDetail;
  /** When its camera last sent a picture. The picture itself is at /api/admin/printers/<id>/camera. */
  snapshotAt: string | null;
  lastSeenAt: string | null;
  online: boolean;
  /** The bridge connection allowed to speak for it. Null: any of them. */
  bridgeId: string | null;
  /** The job it is printing, or is about to start. */
  jobId: string | null;
  jobTitle: string | null;
}

/** The job a printer is on: sent to it, printing, or paused. */
export const ACTIVE_JOB_STATUSES = ['dispatched', 'printing', 'paused'];
const ACTIVE_JOB_SQL = `status in ('dispatched', 'printing', 'paused') or (status = 'approved' and bed_confirmed_at is not null)`;

/** A printer counts as gone when the bridge has not spoken for this long. */
export const OFFLINE_AFTER_SECONDS = 75;

function mapPrinter(row: Row): Printer {
  const bed = fromJson<Partial<{ x: number; y: number; z: number }>>(row.bed_mm, {});
  const num = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const lastSeen = (row.last_seen_at as string | null) ?? null;
  return {
    id: String(row.id),
    name: String(row.name),
    kind: row.kind as PrinterKind,
    model: (row.model as string | null) ?? null,
    bedMm: { x: num(bed.x), y: num(bed.y), z: num(bed.z) },
    nozzleMm: num(row.nozzle_mm),
    materials: fromJson<string[]>(row.materials, []),
    state: row.state as PrinterState,
    detail: fromJson<PrinterDetail>(row.detail, {}),
    snapshotAt: (row.snapshot_at as string | null) ?? null,
    lastSeenAt: lastSeen,
    online: row.state !== 'offline' && !!lastSeen && Date.now() - Date.parse(lastSeen) < OFFLINE_AFTER_SECONDS * 1000,
    bridgeId: (row.bridge_id as string | null) ?? null,
    jobId: (row.job_id as string | null) ?? null,
    jobTitle: (row.job_title as string | null) ?? null,
  };
}

const PRINTER_COLUMNS = `p.*, j.id as job_id, j.title as job_title`;

async function printers(where: string, params: unknown[] = []): Promise<Printer[]> {
  const db = await getDb();
  const { rows } = await db.query(
    `select ${PRINTER_COLUMNS} from printers p
     left join jobs j on j.printer_id = p.id and (${ACTIVE_JOB_SQL})
     where ${where} order by p.sort, p.created_at, p.name`,
    params,
  );
  return rows.map(mapPrinter);
}

export async function listPrinters(): Promise<Printer[]> {
  return printers('true');
}

export async function printerById(id: string): Promise<Printer | null> {
  return (await printers('p.id = $1', [id]))[0] ?? null;
}

export interface PrinterInput {
  name: string;
  kind: PrinterKind;
  model: string | null;
  bedMm: { x: number; y: number; z: number };
  nozzleMm: number;
  materials: string[];
}

/** What the maker typed about a printer, checked. */
export function cleanPrinter(input: Record<string, unknown>, fallback?: Partial<PrinterInput>): Check<PrinterInput> {
  const fail = (error: string, field?: string): Failure => ({ ok: false, error, field });
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 60) : '';
  if (!name && fallback?.name === undefined) return fail('Give the printer a name.', 'name');
  const kind = typeof input.kind === 'string' && input.kind in PRINTER_KIND_LABEL ? (input.kind as PrinterKind) : fallback?.kind;
  if (!kind) return fail('Choose what software runs the printer.', 'kind');
  const num = (value: unknown, min: number, max: number, before?: number) => {
    const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
    return Number.isFinite(n) && n >= min && n <= max ? n : (before ?? Number.NaN);
  };
  const bed = fromJson<Partial<{ x: number; y: number; z: number }>>(input.bedMm, {});
  const before = fallback?.bedMm ?? { x: 220, y: 220, z: 250 };
  const bedMm = { x: num(bed.x, 50, 2000, before.x), y: num(bed.y, 50, 2000, before.y), z: num(bed.z, 50, 3000, before.z) };
  const nozzleMm = num(input.nozzleMm, 0.1, 2, fallback?.nozzleMm ?? 0.4);
  if ([bedMm.x, bedMm.y, bedMm.z, nozzleMm].some((n) => !Number.isFinite(n))) return fail('Enter the bed size in millimetres and the nozzle size.', 'bedMm');
  const materials = Array.isArray(input.materials) ? input.materials.filter((m): m is string => typeof m === 'string').slice(0, 12) : (fallback?.materials ?? []);
  return {
    ok: true,
    value: {
      name: name || fallback?.name || 'Printer',
      kind,
      model: typeof input.model === 'string' && input.model.trim() ? input.model.trim().slice(0, 80) : (fallback?.model ?? null),
      bedMm,
      nozzleMm,
      materials,
    },
  };
}

export async function addPrinter(input: PrinterInput, bridgeId: string | null): Promise<Printer> {
  const db = await getDb();
  const id = `prt_${shortId(8)}`;
  await db.query(
    `insert into printers (id, name, kind, model, bed_mm, nozzle_mm, materials, bridge_id, sort)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, $8, (select coalesce(max(sort), 0) + 1 from printers))`,
    [id, input.name, input.kind, input.model, jsonb(input.bedMm), input.nozzleMm, jsonb(input.materials), bridgeId],
  );
  return (await printerById(id))!;
}

export async function updatePrinter(id: string, input: PrinterInput, bridgeId: string | null): Promise<Printer | null> {
  const db = await getDb();
  await db.query(`update printers set name = $2, kind = $3, model = $4, bed_mm = $5::jsonb, nozzle_mm = $6, materials = $7::jsonb, bridge_id = $8 where id = $1`, [
    id,
    input.name,
    input.kind,
    input.model,
    jsonb(input.bedMm),
    input.nozzleMm,
    jsonb(input.materials),
    bridgeId,
  ]);
  return printerById(id);
}

/** Refuses while a job is on the printer or waiting for it. */
export async function removePrinter(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>(
    `select count(*)::int as n from jobs where printer_id = $1 and (status in ('pending', 'approved', 'dispatched', 'printing', 'paused', 'failed') or (${ACTIVE_JOB_SQL}))`,
    [id],
  );
  if ((rows[0]?.n ?? 0) > 0) return { ok: false, error: 'There are jobs on this printer. Cancel or move them first.' };
  await db.query('delete from alerts where printer_id = $1', [id]);
  await db.query('update jobs set printer_id = null where printer_id = $1', [id]);
  await db.query('delete from printers where id = $1', [id]);
  return { ok: true };
}

// --- Bridge connections ---------------------------------------------------------------
// One token per computer that runs the bridge program. The token is shown once
// when made; only its hash is kept.

export interface BridgeToken {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  /** How many printers this connection may speak for. */
  printers: number;
}

const TOKEN_PREFIX = 'printr_bridge_';

export function isBridgeToken(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(TOKEN_PREFIX) && value.length < 200;
}

export async function createBridgeToken(name: string): Promise<{ token: BridgeToken; secret: string }> {
  const db = await getDb();
  const id = `brg_${shortId(8)}`;
  const secret = TOKEN_PREFIX + randomToken(24);
  await db.query('insert into bridge_tokens (id, token_hash, name) values ($1, $2, $3)', [id, tokenHash(secret), name.trim().slice(0, 60) || 'Bridge']);
  return { token: (await listBridgeTokens()).find((t) => t.id === id)!, secret };
}

function mapBridge(row: Row): BridgeToken {
  return {
    id: String(row.id),
    name: String(row.name),
    createdAt: String(row.created_at),
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    revokedAt: (row.revoked_at as string | null) ?? null,
    printers: Number(row.printers ?? 0),
  };
}

export async function listBridgeTokens(): Promise<BridgeToken[]> {
  const db = await getDb();
  const { rows } = await db.query(`select b.*, (select count(*)::int from printers p where p.bridge_id = b.id) as printers from bridge_tokens b order by b.created_at`);
  return rows.map(mapBridge);
}

export async function revokeBridgeToken(id: string): Promise<void> {
  const db = await getDb();
  await db.query('update bridge_tokens set revoked_at = now() where id = $1 and revoked_at is null', [id]);
}

/** The connection a token belongs to, or null for a token that is wrong or withdrawn. */
export async function bridgeByToken(secret: string, ipHash: string | null): Promise<{ id: string; name: string } | null> {
  if (!isBridgeToken(secret)) return null;
  const db = await getDb();
  const { rows } = await db.query<{ id: string; name: string; last_used_at: string | null }>(
    'select id, name, last_used_at from bridge_tokens where token_hash = $1 and revoked_at is null',
    [tokenHash(secret)],
  );
  const row = rows[0];
  if (!row) return null;
  // Noting the visit matters for the list on screen; once a minute is often enough.
  if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) {
    await db.query('update bridge_tokens set last_used_at = now(), last_ip_hash = $2 where id = $1', [row.id, ipHash]);
  }
  return { id: row.id, name: row.name };
}

/** Whether a bridge connection may speak for a printer. */
export function bridgeServes(printer: Pick<Printer, 'bridgeId'>, bridge: { id: string }): boolean {
  return !printer.bridgeId || printer.bridgeId === bridge.id;
}

// --- What the bridge reports ----------------------------------------------------------

/** One report from the bridge about one printer. Anything missing is left as it was. */
export interface PrinterReport {
  state?: Exclude<PrinterState, 'offline'>;
  detail?: PrinterDetail;
  event?: { type: 'started' | 'finished' | 'failed' | 'cancelled'; error?: string | null };
}

const numOrNull = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The report with only what is allowed through, so nothing odd is stored. */
export function cleanReport(input: Record<string, unknown>): PrinterReport {
  const d = (input.detail && typeof input.detail === 'object' ? input.detail : {}) as Record<string, unknown>;
  const state = typeof input.state === 'string' && ['idle', 'printing', 'paused', 'error', 'busy'].includes(input.state) ? (input.state as PrinterReport['state']) : undefined;
  const event = (input.event && typeof input.event === 'object' ? input.event : null) as Record<string, unknown> | null;
  return {
    state,
    detail: {
      nozzleC: numOrNull(d.nozzleC),
      nozzleTargetC: numOrNull(d.nozzleTargetC),
      bedC: numOrNull(d.bedC),
      bedTargetC: numOrNull(d.bedTargetC),
      chamberC: numOrNull(d.chamberC),
      progress: typeof d.progress === 'number' && Number.isFinite(d.progress) ? Math.max(0, Math.min(100, d.progress)) : undefined,
      layer: numOrNull(d.layer),
      totalLayers: numOrNull(d.totalLayers),
      etaSeconds: numOrNull(d.etaSeconds),
      elapsedSeconds: numOrNull(d.elapsedSeconds),
      file: typeof d.file === 'string' ? d.file.slice(0, 200) : undefined,
      message: typeof d.message === 'string' ? d.message.slice(0, 300) : undefined,
      error: typeof d.error === 'string' ? d.error.slice(0, 500) : undefined,
    },
    event: event && typeof event.type === 'string' && ['started', 'finished', 'failed', 'cancelled'].includes(event.type) ? { type: event.type as NonNullable<PrinterReport['event']>['type'], error: typeof event.error === 'string' ? event.error.slice(0, 500) : null } : undefined,
  };
}

/**
 * Stores a report. Returns the printer as it now stands, with `detail` holding
 * what was kept from before where the report said nothing.
 */
export async function applyReport(printer: Printer, report: PrinterReport): Promise<Printer> {
  const db = await getDb();
  const before = printer.detail;
  const detail: PrinterDetail = { ...before };
  for (const [key, value] of Object.entries(report.detail ?? {})) {
    if (value !== null && value !== undefined) (detail as Record<string, unknown>)[key] = value;
    else if (value === null) (detail as Record<string, unknown>)[key] = null;
  }
  // Progress that moves is noted; progress that stands still for long is an alert.
  if (typeof detail.progress === 'number' && detail.progress !== before.lastProgress) {
    detail.lastProgress = detail.progress;
    detail.progressAt = new Date().toISOString();
  }
  if (report.state && report.state !== 'printing') detail.progressAt = undefined;
  const state = report.state ?? printer.state;
  await db.query(`update printers set state = $2, detail = $3::jsonb, last_seen_at = now() where id = $1`, [printer.id, state, jsonb(detail)]);
  return { ...printer, state, detail, lastSeenAt: new Date().toISOString(), online: true };
}

/**
 * Printers whose bridge has gone quiet are marked offline, and an alert is
 * raised for one that was in the middle of something. Called whenever a
 * bridge or the dashboard talks to the app.
 */
export async function sweepPrinters(): Promise<void> {
  const db = await getDb();
  const { rows } = await db.query<{ id: string; name: string; job_title: string | null }>(
    `select p.id, p.name, j.title as job_title from printers p
     left join jobs j on j.printer_id = p.id and j.status in ('dispatched', 'printing', 'paused')
     where p.state <> 'offline' and (p.last_seen_at is null or p.last_seen_at < now() - ($1::int * interval '1 second'))`,
    [OFFLINE_AFTER_SECONDS],
  );
  if (rows.length === 0) return;
  await db.query(`update printers set state = 'offline' where id = any($1::text[])`, [rows.map((r) => r.id)]);
  for (const row of rows) {
    if (row.job_title) {
      await raiseAlert({ printerId: row.id, kind: 'offline', severity: 'critical', message: `${row.name} stopped answering while printing “${row.job_title}”. Check that the printer and the computer running the bridge are still on.` });
    }
  }
}

/** Keeps the latest picture only: the one before is removed. */
export async function setSnapshot(printerId: string, fileId: string): Promise<void> {
  const db = await getDb();
  const { rows } = await db.query<{ snapshot_file_id: string | null }>('select snapshot_file_id from printers where id = $1', [printerId]);
  const old = rows[0]?.snapshot_file_id;
  await db.query('update printers set snapshot_file_id = $2, snapshot_at = now() where id = $1', [printerId, fileId]);
  if (old && old !== fileId) await db.query('delete from files where id = $1', [old]);
}

/** The file holding the printer's latest picture, when it has sent one. */
export async function snapshotOf(printerId: string): Promise<{ fileId: string; at: string | null } | null> {
  const db = await getDb();
  const { rows } = await db.query<{ snapshot_file_id: string | null; snapshot_at: string | null }>('select snapshot_file_id, snapshot_at from printers where id = $1', [printerId]);
  const row = rows[0];
  return row?.snapshot_file_id ? { fileId: String(row.snapshot_file_id), at: row.snapshot_at ?? null } : null;
}

// --- Alerts ---------------------------------------------------------------------------

export interface Alert {
  id: string;
  printerId: string | null;
  printerName: string | null;
  jobId: string | null;
  jobTitle: string | null;
  kind: AlertKind;
  message: string;
  severity: AlertSeverity;
  createdAt: string;
  resolvedAt: string | null;
}

function mapAlert(row: Row): Alert {
  return {
    id: String(row.id),
    printerId: (row.printer_id as string | null) ?? null,
    printerName: (row.printer_name as string | null) ?? null,
    jobId: (row.job_id as string | null) ?? null,
    jobTitle: (row.job_title as string | null) ?? null,
    kind: row.kind as AlertKind,
    message: String(row.message),
    severity: row.severity as AlertSeverity,
    createdAt: String(row.created_at),
    resolvedAt: (row.resolved_at as string | null) ?? null,
  };
}

export async function listAlerts(options: { open?: boolean; limit?: number } = {}): Promise<Alert[]> {
  const db = await getDb();
  const { rows } = await db.query(
    `select a.*, p.name as printer_name, j.title as job_title from alerts a
     left join printers p on p.id = a.printer_id left join jobs j on j.id = a.job_id
     where ($1::boolean = false or a.resolved_at is null)
     order by a.created_at desc limit $2`,
    [options.open !== false, options.limit ?? 30],
  );
  return rows.map(mapAlert);
}

/** Raised once per problem: an open alert of the same kind on the same printer is left as it is. */
export async function raiseAlert(input: { printerId?: string | null; jobId?: string | null; kind: AlertKind; severity: AlertSeverity; message: string }): Promise<Alert | null> {
  const db = await getDb();
  const { rows } = await db.query<{ id: string }>(
    `select id from alerts where kind = $1 and resolved_at is null and printer_id is not distinct from $2::text and job_id is not distinct from $3::uuid limit 1`,
    [input.kind, input.printerId ?? null, input.jobId ?? null],
  );
  if (rows[0]) return null;
  const id = newId();
  await db.query(`insert into alerts (id, printer_id, job_id, kind, message, severity) values ($1, $2, $3, $4, $5, $6)`, [id, input.printerId ?? null, input.jobId ?? null, input.kind, input.message.slice(0, 500), input.severity]);
  const alert = (await listAlerts({ limit: 50 })).find((a) => a.id === id) ?? null;
  if (alert) {
    // The maker hears about it at once, on the phone too when a push topic is set.
    await notifyMakers(
      { kind: 'alert', title: `Printer alert: ${ALERT_LABEL[input.kind]}`, body: input.message, link: '/admin/prints', email: makerAlertEmail(`${ALERT_LABEL[input.kind]}: ${alert.printerName ?? 'Printer'}`, input.message) },
      { push: { title: `${alert.printerName ?? 'Printer'}: ${ALERT_LABEL[input.kind]}`, priority: input.severity === 'critical' ? 'urgent' : 'high' } },
    );
  }
  return alert;
}

/** Closes open alerts: all for a printer, or only some kinds, or only those of one job. */
export async function resolveAlerts(options: { printerId?: string | null; jobId?: string | null; kinds?: AlertKind[]; ids?: string[] }): Promise<void> {
  const db = await getDb();
  const conditions: string[] = ['resolved_at is null'];
  const params: unknown[] = [];
  if (options.printerId) {
    params.push(options.printerId);
    conditions.push(`printer_id = $${params.length}`);
  }
  if (options.jobId) {
    params.push(options.jobId);
    conditions.push(`job_id = $${params.length}::uuid`);
  }
  if (options.kinds?.length) {
    params.push(options.kinds);
    conditions.push(`kind = any($${params.length}::text[])`);
  }
  if (options.ids?.length) {
    params.push(options.ids);
    conditions.push(`id = any($${params.length}::uuid[])`);
  }
  await db.query(`update alerts set resolved_at = now() where ${conditions.join(' and ')}`, params);
}

// --- Reading a report for trouble ------------------------------------------------------

/** Temperatures past these are reported, whatever the printer's software thinks. */
export const LIMITS = { nozzleMaxC: 330, nozzleOverTargetC: 40, bedMaxC: 135, bedOverTargetC: 25, nozzleUnderTargetC: 30, stalledMinutes: 10 };

export interface ReportVerdict {
  raise: { kind: AlertKind; severity: AlertSeverity; message: string }[];
  resolve: AlertKind[];
}

/** Goes by one report: what is wrong now, and what was wrong and is fine again. */
export function judgeReport(printer: Pick<Printer, 'name' | 'detail'>, report: PrinterReport): ReportVerdict {
  const verdict: ReportVerdict = { raise: [], resolve: [] };
  const d = report.detail ?? {};
  const state = report.state;
  if (state === 'error') {
    verdict.raise.push({ kind: 'printer_error', severity: 'critical', message: `${printer.name} reports an error${d.message ? `: ${d.message}` : '.'}` });
  } else if (state) {
    verdict.resolve.push('printer_error');
  }
  const printing = state === 'printing' || state === 'paused';
  if (d.nozzleC != null && (d.nozzleC > LIMITS.nozzleMaxC || (d.nozzleTargetC != null && d.nozzleTargetC > 0 && d.nozzleC > d.nozzleTargetC + LIMITS.nozzleOverTargetC))) {
    verdict.raise.push({ kind: 'temp_high', severity: 'critical', message: `${printer.name}: the nozzle is at ${Math.round(d.nozzleC)} °C${d.nozzleTargetC ? `, ${Math.round(d.nozzleC - d.nozzleTargetC)} ° over its ${Math.round(d.nozzleTargetC)} ° target` : ''}.` });
  }
  if (d.bedC != null && (d.bedC > LIMITS.bedMaxC || (d.bedTargetC != null && d.bedTargetC > 0 && d.bedC > d.bedTargetC + LIMITS.bedOverTargetC))) {
    verdict.raise.push({ kind: 'temp_high', severity: 'critical', message: `${printer.name}: the bed is at ${Math.round(d.bedC)} °C${d.bedTargetC ? `, ${Math.round(d.bedC - d.bedTargetC)} ° over its ${Math.round(d.bedTargetC)} ° target` : ''}.` });
  }
  if (!verdict.raise.some((a) => a.kind === 'temp_high')) verdict.resolve.push('temp_high');
  if (printing && d.nozzleC != null && d.nozzleTargetC != null && d.nozzleTargetC > 0 && d.nozzleC < d.nozzleTargetC - LIMITS.nozzleUnderTargetC) {
    verdict.raise.push({ kind: 'temp_low', severity: 'warning', message: `${printer.name}: the nozzle is at ${Math.round(d.nozzleC)} °C, ${Math.round(d.nozzleTargetC - d.nozzleC)} ° under its target while printing. The layers may not stick.` });
  } else {
    verdict.resolve.push('temp_low');
  }
  return verdict;
}

/** Whole minutes a printing printer's progress has stood still for, or 0. */
export function stalledMinutes(detail: PrinterDetail): number {
  if (!detail.progressAt || typeof detail.lastProgress !== 'number') return 0;
  return Math.max(0, (Date.now() - Date.parse(detail.progressAt)) / 60_000);
}

const stale = (snapshotAt: string | null, seconds: number) => !snapshotAt || Date.now() - Date.parse(snapshotAt) > seconds * 1000;

/**
 * Whether the bed can be confirmed clear from here. `blocking` stops the print
 * from starting. `note` is said but does not stop it: a printer with no camera,
 * or whose picture is old, is confirmed by the maker looking at the bed.
 */
export function bedCheck(printer: Pick<Printer, 'state' | 'detail' | 'snapshotAt' | 'lastSeenAt' | 'kind'>): { blocking: string | null; note: string | null } {
  if (stale(printer.lastSeenAt, OFFLINE_AFTER_SECONDS)) return { blocking: 'The printer is not answering. Bring it back before starting a print.', note: null };
  if (printer.state === 'error') return { blocking: 'The printer reports an error. Clear it first.', note: null };
  if (printer.state !== 'idle' && printer.state !== 'busy') return { blocking: 'The printer is busy with another print.', note: null };
  if (stale(printer.snapshotAt, 90)) {
    return { blocking: null, note: 'There is no fresh picture from the printer’s camera. Look at the bed yourself before you tick the box.' };
  }
  return { blocking: null, note: null };
}
