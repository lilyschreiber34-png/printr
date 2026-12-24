// Print jobs: what goes to which printer, and what became of it.
//
// A job only starts after two separate yeses from the maker: it is approved,
// and then the bed is confirmed clear while the printer is in view. From there
// the bridge program (bridge/) carries the commands to the printer and reports
// back; this module keeps the queue, the jobs and the orders in step.
import { fromJson, getDb, jsonb, type Row, type Sql } from '@/db';
import { toBinaryStl } from './cad/stl';
import { describeOptions, getProductById, normalizeOptions, resolveProduct } from './catalog';
import { exportDesign, getDesign, listDesigns } from './designs';
import { saveFile } from './files';
import { newId } from './ids';
import { isMaterialId, type MaterialId } from './materials';
import { internalNote, orderById, printerMoved, type Failure, type Order } from './orders';
import { bedCheck, printerById, raiseAlert, resolveAlerts, type Printer, type PrinterReport } from './printers';
import { listProfiles, profileById, type SliceProfile, type SliceSettings } from './profiles';
import { JOB_LABEL, JOB_LIVE, type JobStatus } from './printing-shared';

export { JOB_LABEL };
export type { JobStatus };

export type JobAction = 'start' | 'pause' | 'resume' | 'cancel' | 'emergency';

export interface Job {
  id: string;
  orderId: string | null;
  orderNumber: number | null;
  orderTitle: string | null;
  buyerName: string | null;
  title: string;
  source: 'order' | 'manual';
  status: JobStatus;
  printerId: string | null;
  printerName: string | null;
  profileId: string | null;
  profileName: string | null;
  /** A slicer profile file on the maker's computer, used as it is. */
  profileFile: string | null;
  /** The settings the job was approved with. */
  settings: SliceSettings | null;
  modelFileId: string | null;
  modelName: string | null;
  material: MaterialId | null;
  color: string | null;
  /** A G-code file already on the printer, to print instead of slicing the model. */
  gcode: string | null;
  approvedAt: string | null;
  bedConfirmedAt: string | null;
  dispatchedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  progress: number;
  layer: number | null;
  totalLayers: number | null;
  etaSeconds: number | null;
  error: string | null;
  note: string | null;
  frames: number;
  createdAt: string;
  updatedAt: string;
}

export interface JobCommand {
  id: string;
  jobId: string | null;
  printerId: string | null;
  type: JobAction;
  payload: Record<string, unknown>;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

function mapJob(row: Row): Job {
  return {
    id: String(row.id),
    orderId: text(row.order_id),
    orderNumber: row.order_number == null ? null : Number(row.order_number),
    orderTitle: text(row.order_title),
    buyerName: text(row.buyer_name),
    title: String(row.title),
    source: row.source === 'manual' ? 'manual' : 'order',
    status: row.status as JobStatus,
    printerId: text(row.printer_id),
    printerName: text(row.printer_name),
    profileId: text(row.profile_id),
    profileName: text(row.profile_name),
    profileFile: text(row.profile_file),
    settings: Object.keys(fromJson<Record<string, unknown>>(row.settings, {})).length ? (fromJson(row.settings, {}) as SliceSettings) : null,
    modelFileId: text(row.model_file_id),
    modelName: text(row.model_name),
    material: isMaterialId(row.material) ? row.material : null,
    color: text(row.color),
    gcode: text(row.gcode),
    approvedAt: text(row.approved_at),
    bedConfirmedAt: text(row.bed_confirmed_at),
    dispatchedAt: text(row.dispatched_at),
    startedAt: text(row.started_at),
    finishedAt: text(row.finished_at),
    progress: Number(row.progress ?? 0),
    layer: row.layer == null ? null : Number(row.layer),
    totalLayers: row.total_layers == null ? null : Number(row.total_layers),
    etaSeconds: row.eta_seconds == null ? null : Number(row.eta_seconds),
    error: text(row.error),
    note: text(row.note),
    frames: Number(row.frames ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

// The job with its order, printer and profile named. Jobs still in play come
// first, the one furthest along at the top.
const JOB_QUERY = `select * from (
  select j.*, o.number as order_number, o.title as order_title, u.name as buyer_name, p.name as printer_name,
         pr.name as profile_name, pr.profile_file as profile_file,
         (select count(*)::int from print_frames f where f.job_id = j.id) as frames,
         case j.status when 'printing' then 0 when 'paused' then 1 when 'dispatched' then 2 when 'approved' then 3 when 'failed' then 4 when 'pending' then 5 else 6 end as place
  from jobs j
  left join orders o on o.id = j.order_id
  left join users u on u.id = o.buyer_id
  left join printers p on p.id = j.printer_id
  left join profiles pr on pr.id = j.profile_id
) s`;

/** Jobs in play: waiting, starting, or on the printer. */
export function jobLive(job: Pick<Job, 'status'>): boolean {
  return JOB_LIVE.includes(job.status);
}

export async function listJobs(options: { active?: boolean; limit?: number; recentMinutes?: number } = {}): Promise<Job[]> {
  const db = await getDb();
  // Jobs still in play come first, then the ones that ended lately: a print that just came off stays in sight a while.
  const { rows } = await db.query(`${JOB_QUERY} where $1::boolean = false or s.place < 6 or s.updated_at > now() - ($3::int * interval '1 minute') order by s.place, s.created_at limit $2`, [options.active !== false, options.limit ?? 60, options.recentMinutes ?? 0]);
  return rows.map(mapJob);
}

export async function jobById(id: string): Promise<Job | null> {
  const db = await getDb();
  const { rows } = await db.query(`${JOB_QUERY} where s.id = $1`, [id]);
  return rows[0] ? mapJob(rows[0]) : null;
}

export async function jobsForOrder(orderId: string): Promise<Job[]> {
  const db = await getDb();
  const { rows } = await db.query(`${JOB_QUERY} where s.order_id = $1 order by s.created_at`, [orderId]);
  return rows.map(mapJob);
}

export type JobResult = { ok: true; job: Job } | Failure;

// --- Making jobs from an order ---------------------------------------------------------

interface ModelFile {
  fileId: string;
  name: string;
}

/** The printable model of a custom order: the design the buyer approved, as an STL file. */
async function modelForDesign(order: Order, designId: string | null, byUserId: string): Promise<ModelFile | Failure> {
  const design = (designId ? await getDesign(designId) : null) ?? (await listDesigns(order.id)).at(-1) ?? null;
  if (!design) return { ok: false, error: 'This request has no model yet. Send a design and a price first.' };
  const request = order.request;
  const exported = await exportDesign(design, 'stl', { ownerId: order.buyerId, byUserId, color: request?.color ?? 'orange', material: request?.material ?? 'pla' });
  if (!exported) return { ok: false, error: 'This design has no printable model. Upload an STL or 3MF for it first.' };
  return { fileId: exported.file.fileId, name: exported.file.name };
}

/** One shop item as ordered: its model at the ordered size, as an STL file, with what it is made of. */
async function modelForItem(order: Order, item: Order['items'][number], copy: number): Promise<(ModelFile & { material: MaterialId; color: string; label: string }) | Failure> {
  const product = await getProductById(item.productId);
  if (!product || !product.template) return { ok: false, error: `“${item.name}” is no longer in the shop, so it cannot be printed from here.` };
  const options = normalizeOptions(product, item.options);
  const resolved = resolveProduct(product, options);
  const base = `printr-order-${order.number}-${item.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item'}`;
  const name = `${base}${item.quantity > 1 ? `-copy-${copy}` : ''}.stl`;
  const file = await saveFile({ kind: 'model', name, bytes: toBinaryStl(resolved.mesh, name.replace(/\.stl$/, '')), ownerId: order.buyerId });
  return { fileId: file.id, name, material: options.material, color: options.color, label: describeOptions(resolved, options) };
}

export interface NewJobsInput {
  orderId?: unknown;
  printerId?: unknown;
  profileId?: unknown;
  note?: unknown;
}

/**
 * Puts a paid order in the print queue: one job per physical copy. Each job
 * carries its own model file, so a reprint later needs nothing from the buyer.
 */
export async function createJobs(input: NewJobsInput, byUserId: string): Promise<{ ok: true; jobs: Job[] } | Failure> {
  const order = typeof input.orderId === 'string' ? await orderById(input.orderId) : null;
  if (!order) return { ok: false, error: 'That order is not there.' };
  if (order.paymentStatus !== 'paid') return { ok: false, error: 'An order has to be paid for before it is printed.' };
  if (order.status === 'cancelled') return { ok: false, error: 'This order was cancelled.' };
  if ((await jobsForOrder(order.id)).some(jobLive)) return { ok: false, error: 'This order already has a print in the queue or on a printer.' };
  const printer = typeof input.printerId === 'string' && input.printerId ? await printerById(input.printerId) : null;
  if (typeof input.printerId === 'string' && input.printerId && !printer) return { ok: false, error: 'That printer is not there.', field: 'printerId' };
  const profile = typeof input.profileId === 'string' && input.profileId ? await profileById(input.profileId) : null;
  if (typeof input.profileId === 'string' && input.profileId && !profile) return { ok: false, error: 'That profile is not there.', field: 'profileId' };
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) || null : null;
  const db = await getDb();

  // Every model is made before any job is written, so a job is never left without its file.
  const copies: { title: string; material: MaterialId; color: string; model: ModelFile }[] = [];
  if (order.kind === 'custom') {
    const model = await modelForDesign(order, order.approvedDesignId ?? order.breakdown.final?.designId ?? null, byUserId);
    if (!('fileId' in model)) return model;
    const quantity = Math.max(1, Math.min(20, order.request?.quantity ?? 1));
    for (let copy = 1; copy <= quantity; copy++) {
      copies.push({ title: `#${order.number} ${order.title}${quantity > 1 ? ` (${copy} of ${quantity})` : ''}`, material: order.request?.material ?? 'pla', color: order.request?.color ?? 'orange', model });
    }
  } else {
    for (const item of order.items) {
      for (let copy = 1; copy <= Math.max(1, Math.min(20, item.quantity)); copy++) {
        const model = await modelForItem(order, item, copy);
        if (!('fileId' in model)) return model;
        copies.push({ title: `#${order.number} ${item.name} · ${model.label}${item.quantity > 1 ? ` (${copy} of ${item.quantity})` : ''}`, material: model.material, color: model.color, model });
      }
    }
  }

  const ids: string[] = [];
  await db.tx(async (tx) => {
    for (const piece of copies) {
      const id = newId();
      // A profile is only of use for its own material; any other is left out and chosen later.
      const useProfile = profile && (!profile.material || profile.material === piece.material) ? profile.id : null;
      await tx.query(
        `insert into jobs (id, order_id, title, source, status, printer_id, profile_id, model_file_id, qty, material, color, note)
         values ($1, $2, $3, 'order', 'pending', $4, $5, $6, 1, $7, $8, $9)`,
        [id, order.id, piece.title.slice(0, 140), printer?.id ?? null, useProfile, piece.model.fileId, piece.material, piece.color, note],
      );
      ids.push(id);
    }
  });
  // Read back after the transaction: on a hosted database another connection cannot see rows not yet committed.
  const made: Job[] = [];
  for (const id of ids) made.push((await jobById(id))!);
  // An order that was printed and checked, and is being printed again, goes back in the queue.
  if (order.status === 'quality_check') await printerMoved(order.id, 'again');
  return { ok: true, jobs: made };
}

// --- Writing: what every change shares ---------------------------------------------------

async function setStatus(job: Job, status: JobStatus, extra: { error?: string | null; progress?: number } = {}): Promise<Job> {
  const db = await getDb();
  const sets = ['status = $2', 'error = $3', 'updated_at = now()'];
  const params: unknown[] = [job.id, status, extra.error ?? null];
  // The first moment counts: a job does not get a new start time when it resumes.
  const stamps: [string, JobStatus[]][] = [
    ['dispatched_at', ['dispatched']],
    ['started_at', ['printing']],
    ['finished_at', ['completed', 'failed', 'cancelled']],
  ];
  for (const [column, statuses] of stamps) {
    if (!statuses.includes(status)) continue;
    params.push(new Date().toISOString());
    sets.push(`${column} = coalesce(${column}, $${params.length})`);
  }
  if (extra.progress !== undefined) {
    params.push(extra.progress);
    sets.push(`progress = $${params.length}`);
  }
  await db.query(`update jobs set ${sets.join(', ')} where id = $1`, params);
  return (await jobById(job.id))!;
}

/** Puts a command where the bridge will find it. */
async function enqueue(sql: Sql, jobId: string | null, printerId: string | null, type: JobAction, payload: Record<string, unknown>, byUserId: string | null): Promise<void> {
  await sql.query(`insert into job_commands (id, job_id, printer_id, type, payload, created_by) values ($1, $2, $3, $4, $5::jsonb, $6)`, [newId(), jobId, printerId, type, jsonb(payload), byUserId]);
}

/** What the bridge is told when a job may start. */
function startPayload(job: Job, printer: Printer, profile: SliceProfile | null): Record<string, unknown> {
  return {
    jobId: job.id,
    title: job.title,
    // A file already on the printer, when the maker chose one; otherwise the model is sliced.
    gcode: job.gcode || null,
    gcodeName: `printr-${job.id.slice(0, 8)}.gcode`,
    model: { url: `/api/bridge/model?job=${job.id}`, name: job.modelName ?? 'model.stl', material: job.material ?? 'pla', color: job.color ?? 'orange' },
    // A profile file on the maker's computer is used as it is; otherwise the settings are passed one by one.
    // A profile removed since the job was approved does not matter: the job kept its settings.
    profileFile: profile?.profileFile ?? null,
    settings: profile ? profile.settings : job.settings,
    printer: { kind: printer.kind, nozzleMm: printer.nozzleMm, bedMm: printer.bedMm },
  };
}

/** Stops every job of an order that is still in the queue or on a printer, for an order that was cancelled. */
export async function cancelJobsForOrder(orderId: string, byUserId: string | null): Promise<void> {
  for (const job of (await jobsForOrder(orderId)).filter(jobLive)) await cancelJob(job.id, byUserId ?? '');
}

/** Chooses or changes the printer and profile of a job that has not been sent to the printer. Whatever is left out stays as it is. */
export async function assignJob(jobId: string, input: { printerId?: unknown; profileId?: unknown; gcode?: unknown }, byUserId: string): Promise<JobResult> {
  void byUserId;
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (!['pending', 'failed'].includes(job.status) && !(job.status === 'approved' && !job.bedConfirmedAt)) {
    return { ok: false, error: 'This job is under way. Cancel it and print it again to change it.' };
  }
  // Left out keeps what the job has; null or an empty string clears it.
  const wanted = (given: unknown, had: string | null) => (given === undefined ? had : typeof given === 'string' && given ? given : null);
  const printerId = wanted(input.printerId, job.printerId);
  const printer = printerId ? await printerById(printerId) : null;
  if (printerId && !printer) return { ok: false, error: 'That printer is not there.', field: 'printerId' };
  const profileId = wanted(input.profileId, job.profileId);
  const profile = profileId ? await profileById(profileId) : null;
  if (profileId && !profile) return { ok: false, error: 'That profile is not there.', field: 'profileId' };
  const gcode = typeof input.gcode === 'string' ? input.gcode.trim().slice(0, 200) || null : job.gcode;
  const db = await getDb();
  await db.query(`update jobs set printer_id = $2, profile_id = $3, gcode = $4, updated_at = now() where id = $1`, [job.id, printer?.id ?? null, profile?.id ?? null, gcode]);
  return { ok: true, job: (await jobById(job.id))! };
}

/** The first yes: the maker has looked at the job and allows it to be printed. */
export async function approveJob(jobId: string, byUserId: string): Promise<JobResult> {
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (job.status !== 'pending') return { ok: false, error: 'This job has already been approved.' };
  if (!job.printerId || !job.modelFileId) return { ok: false, error: 'Give the job a printer and a model first.' };
  if (!job.profileId && !job.gcode) return { ok: false, error: 'Choose a slicing profile for it first, or name a G-code file on the printer.', field: 'profileId' };
  const profile = job.profileId ? await profileById(job.profileId) : null;
  if (job.profileId && !profile) return { ok: false, error: 'The profile this job points at is gone. Choose another.', field: 'profileId' };
  const printer = await printerById(job.printerId);
  if (!printer) return { ok: false, error: 'The printer this job points at is gone. Choose another.', field: 'printerId' };
  const db = await getDb();
  await db.query(`update jobs set status = 'approved', approved_by = $2, approved_at = now(), settings = $3::jsonb, error = null, updated_at = now() where id = $1`, [job.id, byUserId, jsonb(profile?.settings ?? {})]);
  return { ok: true, job: (await jobById(job.id))! };
}

/**
 * The second yes: the bed is clear. Checked against what the printer last
 * said, then the start command is put where the bridge will find it.
 */
export async function startJob(jobId: string, byUserId: string): Promise<JobResult> {
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (job.status !== 'approved') return { ok: false, error: 'Approve this job first.' };
  if (job.bedConfirmedAt) return { ok: false, error: 'This job has already been sent to the printer.' };
  const printer = job.printerId ? await printerById(job.printerId) : null;
  if (!printer) return { ok: false, error: 'Choose a printer for it first.', field: 'printerId' };
  const check = bedCheck(printer);
  if (check.blocking) return { ok: false, error: check.blocking };
  if (printer.jobId && printer.jobId !== job.id) return { ok: false, error: 'The printer is already down for another job. Wait for that one, or cancel it.' };
  const profile = job.profileId ? await profileById(job.profileId) : null;
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query(`update jobs set bed_confirmed_at = now(), error = null, updated_at = now() where id = $1`, [job.id]);
    await enqueue(tx, job.id, printer.id, 'start', startPayload(job, printer, profile), byUserId);
  });
  return { ok: true, job: (await jobById(job.id))! };
}

const WAITING = { pause: 'Pausing: waiting for the printer to answer.', resume: 'Resuming: waiting for the printer to answer.', cancel: 'Cancelling: waiting for the printer to answer.' } as const;

/** Asks the printer to pause, resume or cancel. The job changes when the bridge says it was done. */
async function sendToPrinter(job: Job, type: 'pause' | 'resume' | 'cancel', byUserId: string): Promise<JobResult> {
  const db = await getDb();
  await enqueue(db, job.id, job.printerId, type, { jobId: job.id }, byUserId);
  await db.query(`update jobs set error = $2, updated_at = now() where id = $1`, [job.id, WAITING[type]]);
  return { ok: true, job: (await jobById(job.id))! };
}

export async function pauseJob(jobId: string, byUserId: string): Promise<JobResult> {
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (job.status !== 'printing') return { ok: false, error: 'Only a print that is running can be paused.' };
  return sendToPrinter(job, 'pause', byUserId);
}

export async function resumeJob(jobId: string, byUserId: string): Promise<JobResult> {
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (job.status !== 'paused') return { ok: false, error: 'This print is not paused.' };
  return sendToPrinter(job, 'resume', byUserId);
}

/** Stops a job. One that has not reached the printer yet simply goes away; one on the printer is told to stop. */
export async function cancelJob(jobId: string, byUserId: string): Promise<JobResult> {
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (job.status === 'cancelled') return { ok: true, job };
  if (!jobLive(job)) return { ok: false, error: 'This job is already finished.' };
  // Nothing has been sent for it, so there is nothing to stop.
  if (!job.bedConfirmedAt && job.status !== 'dispatched') return { ok: true, job: await setStatus(job, 'cancelled') };
  // A printer that is not answering cannot be told to stop. The job is closed here instead, and
  // the maker is left a note to look at the printer itself in case it is still going.
  const printer = job.printerId ? await printerById(job.printerId) : null;
  if (!printer?.online) {
    const closed = await setStatus(job, 'cancelled', { error: 'Cancelled while the printer was not answering. Look at the printer itself: if it is still printing, stop it there.' });
    await afterJobEnds(closed, 'stopped');
    return { ok: true, job: closed };
  }
  return sendToPrinter(job, 'cancel', byUserId);
}

/** The maker's panic button: the printer stops everything, whatever job is on it. */
export async function emergencyStop(printerId: string, byUserId: string): Promise<{ ok: true } | Failure> {
  const printer = await printerById(printerId);
  if (!printer) return { ok: false, error: 'That printer is not there.' };
  if (!printer.online) return { ok: false, error: 'That printer is not answering, so a stop would not reach it.' };
  await enqueue(await getDb(), printer.jobId, printer.id, 'emergency', { jobId: printer.jobId }, byUserId);
  await raiseAlert({ printerId: printer.id, jobId: printer.jobId, kind: 'printer_error', severity: 'critical', message: `${printer.name}: emergency stop sent from the dashboard${printer.jobTitle ? ` while printing “${printer.jobTitle}”` : ''}.` });
  return { ok: true };
}

/** A failed or cancelled job, back in the queue as a new one with everything the same. */
export async function retryJob(jobId: string, byUserId: string): Promise<JobResult> {
  void byUserId;
  const job = await jobById(jobId);
  if (!job) return { ok: false, error: 'That job is not there.' };
  if (job.status !== 'failed' && job.status !== 'cancelled') return { ok: false, error: 'Only a failed or cancelled job can be printed again.' };
  if (job.orderId && (await jobsForOrder(job.orderId)).some((other) => jobLive(other))) return { ok: false, error: 'This order already has a print in the queue or on a printer.' };
  // Printing it again means the failure has been seen to: what was raised for it is closed.
  await resolveAlerts({ jobId: job.id, kinds: ['print_failed', 'stalled', 'temp_low', 'temp_high'] });
  const db = await getDb();
  const id = newId();
  await db.query(
    `insert into jobs (id, order_id, title, source, status, printer_id, profile_id, model_file_id, qty, material, color, gcode, note)
     values ($1, $2, $3, 'order', 'pending', $4, $5, $6, 1, $7, $8, $9, $10)`,
    [id, job.orderId, job.title, job.printerId, job.profileId, job.modelFileId, job.material, job.color, job.gcode, job.note],
  );
  return { ok: true, job: (await jobById(id))! };
}

// --- The bridge's side ------------------------------------------------------------------

/** Commands waiting for a bridge, handed over once. */
export async function claimCommands(bridgeId: string): Promise<JobCommand[]> {
  const db = await getDb();
  const { rows } = await db.query<Row>(
    `select c.id, c.job_id, c.printer_id, c.type, c.payload from job_commands c
     left join printers p on p.id = c.printer_id
     where c.status = 'queued' and (c.printer_id is null or p.bridge_id is null or p.bridge_id = $1)
     order by c.created_at limit 10`,
    [bridgeId],
  );
  if (!rows.length) return [];
  await db.query(`update job_commands set status = 'claimed', claimed_at = now() where id = any($1::uuid[])`, [rows.map((r) => r.id)]);
  return rows.map((r) => ({ id: String(r.id), jobId: text(r.job_id), printerId: text(r.printer_id), type: r.type as JobAction, payload: fromJson<Record<string, unknown>>(r.payload, {}) }));
}

/** How a command went, once the bridge has carried it out. Applied to the job there and then. */
export async function commandResult(commandId: string, ok: boolean, error: string | null): Promise<void> {
  const db = await getDb();
  const { rows } = await db.query<Row>(`select id, job_id, type from job_commands where id = $1 and status = 'claimed'`, [commandId]);
  const command = rows[0];
  // Answered twice, or never handed out: nothing to do.
  if (!command) return;
  await db.query(`update job_commands set status = $2, result = $3 where id = $1`, [commandId, ok ? 'done' : 'failed', error ? error.slice(0, 500) : null]);
  const job = command.job_id ? await jobById(String(command.job_id)) : null;
  if (!job) return;
  const type = String(command.type) as JobAction;
  if (!ok) {
    // A cancel the printer could not carry out, on a printer with nothing on it: the print is gone
    // (it ended, or was stopped at the printer itself, while no bridge was watching). The job is closed.
    const latest = (await jobById(job.id)) ?? job;
    const printer = latest.printerId ? await printerById(latest.printerId) : null;
    if (type === 'cancel' && printer && printer.state !== 'printing' && printer.state !== 'paused' && jobLive(latest)) {
      const closed = await setStatus(latest, 'cancelled', { error: `Nothing was left to cancel: ${error ?? 'the printer had no print running'}` });
      await afterJobEnds(closed, 'stopped');
      return;
    }
    await db.query(`update jobs set error = $2, updated_at = now() where id = $1`, [job.id, `The printer did not ${type} the job: ${error ?? 'it did not answer'}`.slice(0, 500)]);
    if (type === 'start') {
      // The bed was confirmed for a start that never happened. It is confirmed again next time.
      await db.query(`update jobs set bed_confirmed_at = null where id = $1 and status = 'approved'`, [job.id]);
      await raiseAlert({ printerId: job.printerId, jobId: job.id, kind: 'print_failed', severity: 'warning', message: `${job.printerName ?? 'The printer'} did not start “${job.title}”: ${error ?? 'it did not answer'}.` });
    }
    return;
  }
  const fresh = (await jobById(job.id)) ?? job;
  if (type === 'start' && fresh.status === 'approved') await setStatus(fresh, 'dispatched');
  else if (type === 'pause' && fresh.status === 'printing') await setStatus(fresh, 'paused');
  else if (type === 'resume' && fresh.status === 'paused') await setStatus(fresh, 'printing');
  else if (type === 'cancel' && jobLive(fresh)) {
    await setStatus(fresh, 'cancelled');
    await afterJobEnds(fresh, 'stopped');
  }
}

/** Commands a bridge took and never answered for are given up, and the job is put back. */
export async function expireCommands(): Promise<void> {
  const db = await getDb();
  const { rows } = await db.query<Row>(`select id from job_commands where status = 'claimed' and claimed_at < now() - interval '3 minutes'`);
  for (const row of rows) await commandResult(String(row.id), false, 'the bridge did not answer in time');
}

/** Brings a job in line with what its printer is doing right now. */
export async function syncJobFromPrinter(printer: Printer, report: PrinterReport): Promise<void> {
  if (!printer.jobId) return;
  let job = await jobById(printer.jobId);
  if (!job) return;
  const state = report.state;
  const d = report.detail ?? {};
  // Only a job the bridge has taken to the printer counts as the print it reports: a printer
  // started by hand at its own screen must not take credit for a job still waiting its turn.
  if (state === 'printing' && ['dispatched', 'paused'].includes(job.status)) {
    job = await setStatus(job, 'printing');
    if (job.orderId) await printerMoved(job.orderId, 'started');
  } else if (state === 'paused' && job.status === 'printing') {
    job = await setStatus(job, 'paused');
  }
  // The progress, layer and time left come with whatever report carries them, the first one too.
  if ((state === 'printing' || state === 'paused') && typeof d.progress === 'number' && ['printing', 'paused'].includes(job.status)) {
    const db = await getDb();
    await db.query(`update jobs set progress = $2, layer = coalesce($3, layer), total_layers = coalesce($4, total_layers), eta_seconds = $5, updated_at = now() where id = $1`, [
      job.id,
      // Progress only goes up: a printer that reports 0 for a moment does not rewind the bar.
      Math.max(job.progress, Math.min(100, d.progress)),
      d.layer ?? null,
      d.totalLayers ?? null,
      d.etaSeconds ?? null,
    ]);
  }
}

/** What becomes of the order when a job is off the printer: printed, or stopped. Its alerts are closed with it. */
async function afterJobEnds(job: Job, how: 'finished' | 'stopped'): Promise<void> {
  // A print that is over has nothing left to warn about; a failure keeps its alert until the maker has seen to it.
  await resolveAlerts({ jobId: job.id, kinds: how === 'finished' ? ['print_failed', 'stalled'] : ['print_failed', 'stalled', 'temp_low'] });
  if (!job.orderId) return;
  const rest = (await jobsForOrder(job.orderId)).filter((other) => other.id !== job.id && jobLive(other));
  if (how === 'finished') {
    if (rest.length === 0) await printerMoved(job.orderId, 'finished');
    else await internalNote(job.orderId, 'A copy is printed', `“${job.title}” came off the printer. ${rest.length} more to go on this order.`);
  } else if (rest.length === 0) {
    await printerMoved(job.orderId, 'stopped');
  }
}

/** News from the bridge that is not a status: the print began, ended, failed or was stopped. */
export async function applyPrintEvent(printer: Printer, event: NonNullable<PrinterReport['event']>, jobIdHint?: string | null): Promise<void> {
  const job = (jobIdHint ? await jobById(jobIdHint) : null) ?? (printer.jobId ? await jobById(printer.jobId) : null);
  if (!job) return;
  if (event.type === 'started') {
    // A job still waiting for its start to be taken counts only when the bridge names it: a printer
    // that began printing something else must not take credit for it.
    const begun = ['dispatched', 'paused'].includes(job.status) || (job.status === 'approved' && !!jobIdHint);
    if (begun) {
      await setStatus(job, 'printing');
      if (job.orderId) await printerMoved(job.orderId, 'started');
      await resolveAlerts({ printerId: printer.id, kinds: ['print_failed'] });
    }
    return;
  }
  if (event.type === 'finished') {
    if (job.status === 'printing' || job.status === 'paused') {
      await setStatus(job, 'completed', { progress: 100 });
      await afterJobEnds(job, 'finished');
    }
    return;
  }
  if (event.type === 'failed') {
    if (jobLive(job)) {
      const reason = event.error || 'The printer stopped with an error.';
      await setStatus(job, 'failed', { error: reason });
      if (job.orderId) await internalNote(job.orderId, 'Print failed', `“${job.title}”: ${reason}`);
      await raiseAlert({ printerId: printer.id, jobId: job.id, kind: 'print_failed', severity: 'critical', message: `${printer.name} failed while printing “${job.title}”: ${reason}` });
    }
    return;
  }
  if (event.type === 'cancelled' && jobLive(job)) {
    await setStatus(job, 'cancelled');
    await afterJobEnds(job, 'stopped');
  }
}

// --- The timelapse ----------------------------------------------------------------------

export interface Frame {
  idx: number;
  fileId: string;
  capturedAt: string | null;
}

/** A picture from the printer's camera while the job ran, kept for its timelapse. */
export async function addFrame(jobId: string, fileId: string): Promise<void> {
  const db = await getDb();
  const { rows } = await db.query<{ n: number }>('select coalesce(max(idx), -1)::int as n from print_frames where job_id = $1', [jobId]);
  await db.query('insert into print_frames (job_id, idx, file_id, captured_at) values ($1, $2, $3, now())', [jobId, (rows[0]?.n ?? -1) + 1, fileId]);
}

export async function framesForJob(jobId: string): Promise<Frame[]> {
  const db = await getDb();
  const { rows } = await db.query('select idx, file_id, captured_at from print_frames where job_id = $1 order by idx', [jobId]);
  return rows.map((r) => ({ idx: Number(r.idx), fileId: String(r.file_id), capturedAt: text(r.captured_at) }));
}

/** The profiles that suit a job, for the forms on its row. */
export async function profilesFor(material: MaterialId | null): Promise<SliceProfile[]> {
  const all = await listProfiles();
  return material ? all.filter((p) => p.material === material) : all;
}
