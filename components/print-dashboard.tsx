'use client';

/* eslint-disable @next/next/no-img-element -- the camera pictures here are private, never cached and new every few seconds: the image optimiser has nothing to add */
// The print dashboard: every printer with what it is doing and what its camera
// sees, the queue of jobs waiting to be approved or started, and the alerts.
// It asks the app for all of it every few seconds while the page is open.
//
// A print starts on two separate yeses from the maker, and the page keeps them
// apart on purpose: "Approve" on the job, and then, with the printer's camera
// in view, a box that says the bed is clear, and "Start print".
import { AlertTriangle, Camera, Cpu, ListVideo, Octagon, Package, Pause, Play, RotateCcw, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Timelapse } from '@/components/timelapse';
import { Alert, Badge, Button, Empty, Progress } from '@/components/ui';
import { api, timeAgo } from '@/lib/client';
import type { Job } from '@/lib/jobs';
import { colorById, MATERIALS } from '@/lib/materials';
import type { Alert as AlertRow, Printer } from '@/lib/printers';
import { ALERT_LABEL, degrees, forSeconds, JOB_LABEL, JOB_LIVE, JOB_TONE, PRINTER_KIND_LABEL, PRINTER_STATE_LABEL, PRINTER_STATE_TONE } from '@/lib/printing-shared';
import type { SliceProfile } from '@/lib/profiles';

interface Dashboard {
  printers: Printer[];
  jobs: Job[];
  alerts: AlertRow[];
  profiles: SliceProfile[];
  now: string;
}

/** A second between asks is the most the dashboard will ever do; three is the usual. */
const EVERY_MS = 3000;
/** More alerts than this are folded, so the printers stay in sight. */
const SHOWN_ALERTS = 4;

export function PrintDashboard({ initial }: { initial: Dashboard }) {
  const [data, setData] = useState<Dashboard>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [showAllAlerts, setShowAllAlerts] = useState(false);
  const [frames, setFrames] = useState<{ jobId: string; title: string; list: string[] } | null>(null);
  // True until the page has asked for itself once.
  const first = useRef(true);

  const openTimelapse = async (job: Job) => {
    const detail = await api<{ frames: { url: string }[] }>(`/api/admin/prints/${job.id}`);
    setFrames({ jobId: job.id, title: job.title, list: detail.frames.map((f) => f.url) });
  };

  // The timelapse closes with Escape, as a dialog should.
  useEffect(() => {
    if (!frames) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setFrames(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [frames]);

  // "Show every job" asks for the whole list; the usual answer holds the jobs in play and the last hour's.
  const load = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const next = await api<Dashboard>(showAll ? '/api/admin/prints?all=1' : '/api/admin/prints', { signal });
        setData(next);
        setProblem(null);
      } catch (caught) {
        if (signal?.aborted) return;
        setProblem(caught instanceof Error ? caught.message : 'The dashboard could not be brought up to date.');
      }
    },
    [showAll],
  );

  useEffect(() => {
    const controller = new AbortController();
    // Only while somebody is looking: a tab in the background stops asking.
    const tick = () => {
      if (document.visibilityState === 'visible') void load(controller.signal);
    };
    // The first answer was drawn on the server; a change of scope after that is shown at once.
    if (!first.current) tick();
    first.current = false;
    const timer = setInterval(tick, EVERY_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      controller.abort();
    };
  }, [load]);

  /** Does one thing, then brings everything up to date. If it is refused, the reason is shown. */
  async function act(key: string, path: string, body?: unknown, method: 'POST' | 'PATCH' = 'POST'): Promise<boolean> {
    setBusy(key);
    setProblem(null);
    try {
      await api(path, { body, method });
      await load();
      return true;
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : 'That did not work. Try again.');
      return false;
    } finally {
      setBusy(null);
    }
  }

  const job = (path: string) => `/api/admin/prints${path}`;
  const openAlerts = data.alerts.filter((a) => !a.resolvedAt);
  const live = data.jobs.filter((j) => JOB_LIVE.includes(j.status));
  // Jobs that ended stay in sight for an hour, folded into one place unless asked for.
  const anHourAgo = Date.parse(data.now) - 60 * 60_000;
  const ended = (showAll ? data.jobs : data.jobs.filter((j) => Date.parse(j.finishedAt ?? j.updatedAt) > anHourAgo)).filter((j) => !JOB_LIVE.includes(j.status));

  return (
    <div className="space-y-6">
      {problem && (
        <Alert tone="danger">
          <span className="font-bold">Not done.</span> {problem}
        </Alert>
      )}

      {openAlerts.length > 0 && (
        <section aria-label="Alerts" className="space-y-2">
          {(showAllAlerts ? openAlerts : openAlerts.slice(0, SHOWN_ALERTS)).map((alert) => (
            <div key={alert.id} className={`card flex flex-wrap items-center gap-3 border-l-4 p-4 ${alert.severity === 'critical' ? 'border-l-danger bg-danger-soft/40' : 'border-l-warn bg-warn-soft/40'}`}>
              <AlertTriangle className={`h-5 w-5 shrink-0 ${alert.severity === 'critical' ? 'text-danger' : 'text-warn'}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-ink">
                  {ALERT_LABEL[alert.kind]}
                  {alert.printerName ? ` · ${alert.printerName}` : ''}
                </p>
                <p className="text-sm leading-relaxed text-ink-soft">{alert.message}</p>
              </div>
              <Button size="sm" variant="secondary" loading={busy === `alert-${alert.id}`} onClick={() => act(`alert-${alert.id}`, `/api/admin/alerts/${alert.id}`, {})}>
                Dealt with
              </Button>
            </div>
          ))}
          {openAlerts.length > SHOWN_ALERTS && (
            <Button size="sm" variant="ghost" onClick={() => setShowAllAlerts((on) => !on)}>
              {showAllAlerts ? 'Show fewer' : `${openAlerts.length - SHOWN_ALERTS} more alert${openAlerts.length - SHOWN_ALERTS === 1 ? '' : 's'}`}
            </Button>
          )}
        </section>
      )}

      {data.printers.length === 0 ? (
        <Empty icon="🖨️" title="No printers yet" action={<Button href="/admin/printers">Add a printer</Button>}>
          Add the printers in the workshop, then run the bridge program on the computer next to them. Until then nothing can be printed from here.
        </Empty>
      ) : (
        <section aria-label="Printers">
          <ul className="grid gap-4 lg:grid-cols-2">
            {data.printers.map((printer) => (
              <PrinterCard key={printer.id} printer={printer} jobs={data.jobs} busy={busy} onStop={() => act(`stop-${printer.id}`, `/api/admin/printers/${printer.id}/stop`, {})} onJob={(path, body) => act(`${printer.id}-${path}`, job(path), body)} />
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Print queue">
        <div className="mb-3">
          <h2 className="text-xl font-extrabold text-ink">Print queue</h2>
          <p className="text-sm text-muted">
            {live.length === 0 ? 'Nothing waiting.' : `${live.length} job${live.length === 1 ? '' : 's'} waiting or under way.`} A job is approved first, and started only after you have looked at the bed.
          </p>
        </div>
        {live.length === 0 ? (
          <div className="card p-6 text-sm leading-relaxed text-ink-soft">
            No jobs. Open a paid order and choose &ldquo;Send to a printer&rdquo;.
            {data.printers.length > 0 && data.printers.every((p) => !p.online) && ' None of the printers is answering: start the bridge program on the computer next to them (see Printers & profiles).'}
          </div>
        ) : (
          <ul className="space-y-3">
            {live.map((queued) => (
              <JobRow key={queued.id} job={queued} data={data} busy={busy} act={act} onTimelapse={openTimelapse} />
            ))}
          </ul>
        )}

        {ended.length > 0 && (
          <details className="card mt-3 p-4" open={live.length === 0}>
            <summary className="cursor-pointer text-sm font-bold text-ink">Printed or stopped in the last hour ({ended.length})</summary>
            <ul className="mt-3 divide-y divide-line">
              {ended.map((done) => (
                <EndedJob key={done.id} job={done} busy={busy} act={act} onTimelapse={openTimelapse} />
              ))}
            </ul>
            <div className="mt-3">
              <Button size="sm" variant="ghost" onClick={() => setShowAll((on) => !on)}>
                {showAll ? 'Only the last hour' : 'Show older jobs too'}
              </Button>
            </div>
          </details>
        )}
      </section>

      {frames && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-carbon/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Timelapse of ${frames.title}`} onClick={() => setFrames(null)}>
          <div className="w-full max-w-2xl rounded-3xl bg-surface p-4 shadow-pop sm:p-6" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold text-ink">Timelapse · {frames.title}</h2>
              <button type="button" onClick={() => setFrames(null)} className="icon-btn" aria-label="Close the timelapse">
                <X className="h-5 w-5" />
              </button>
            </div>
            <Timelapse frames={frames.list} title={frames.title} />
          </div>
        </div>
      )}
    </div>
  );
}

// --- One printer ------------------------------------------------------------------------------------------

function PrinterCard({ printer, jobs, busy, onStop, onJob }: { printer: Printer; jobs: Job[]; busy: string | null; onStop: () => Promise<boolean>; onJob: (path: string, body: unknown) => Promise<boolean> }) {
  // The stop button asks for a second press, and goes back to sleep after a moment.
  const [arming, setArming] = useState(false);
  // Which picture could not be shown, so a new one from the camera is still tried.
  const [failedPicture, setFailedPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!arming) return;
    const timer = setTimeout(() => setArming(false), 8000);
    return () => clearTimeout(timer);
  }, [arming]);
  const noPicture = failedPicture === printer.snapshotAt;

  const job = jobs.find((j) => j.id === printer.jobId) ?? null;
  const d = printer.detail;
  const printing = printer.state === 'printing';
  const paused = printer.state === 'paused';
  const key = `stop-${printer.id}`;

  return (
    <li className="card overflow-hidden">
      {/* The camera across the top. The whole view is shown, never a crop of it: judging whether the bed is clear needs all of it. */}
      <div className="bed relative aspect-[16/10] w-full">
        {printer.snapshotAt && !noPicture ? (
          <img src={`/api/admin/printers/${printer.id}/camera?v=${encodeURIComponent(printer.snapshotAt)}`} alt={`What the camera on ${printer.name} ${printer.online ? 'sees now' : 'last saw'}`} className="absolute inset-0 h-full w-full object-contain" onError={() => setFailedPicture(printer.snapshotAt)} />
        ) : (
          <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted">
            <span>
              <Camera className="mx-auto mb-2 h-6 w-6" aria-hidden="true" />
              {printer.online ? 'No camera picture yet. The bridge sends one when it can.' : 'No picture while the printer is offline.'}
            </span>
          </p>
        )}
        {printer.snapshotAt && !noPicture && !printer.online && <p className="absolute inset-x-0 bottom-0 bg-carbon/75 px-3 py-1 text-center text-xs font-bold text-paper">No live picture. This one is from {timeAgo(printer.snapshotAt)}.</p>}
        {/* How it is doing sits on the picture, where the eye goes first. */}
        <Badge tone={PRINTER_STATE_TONE[printer.state]} dot className="absolute left-3 top-3 shadow-sm">
          {PRINTER_STATE_LABEL[printer.state]}
        </Badge>
      </div>

      <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="space-y-3">
          <h3 className="text-lg font-extrabold text-ink">{printer.name}</h3>
          <p className="text-xs leading-relaxed text-muted">
            {printer.model ? `${printer.model} · ` : ''}
            {PRINTER_KIND_LABEL[printer.kind]} · {printer.bedMm.x} × {printer.bedMm.y} × {printer.bedMm.z} mm · {printer.nozzleMm} mm nozzle
            <br />
            {printer.online ? 'Answering now' : printer.lastSeenAt ? `Last heard from ${timeAgo(printer.lastSeenAt)}` : 'Has never answered. Is the bridge program running?'}
          </p>

          <dl className="space-y-1 rounded-xl bg-bg-soft px-3 py-2 text-sm">
            <div className="flex items-baseline gap-2">
              <dt className="w-12 text-xs font-bold uppercase tracking-wider text-muted">Nozzle</dt>
              <dd className="tabular font-extrabold text-ink">{degrees(d.nozzleC, d.nozzleTargetC)}</dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="w-12 text-xs font-bold uppercase tracking-wider text-muted">Bed</dt>
              <dd className="tabular font-extrabold text-ink">{degrees(d.bedC, d.bedTargetC)}</dd>
            </div>
          </dl>
        </div>

        <div className="space-y-3">
          <div>
            {job ? (
              <>
                <p className="text-sm font-bold text-ink">{job.title}</p>
                <p className="mt-0.5 text-xs text-muted">
                  {job.orderNumber ? (
                    <Link href={`/admin/orders/${job.orderId}`} className="text-brand no-underline hover:underline">
                      Order #{job.orderNumber}
                    </Link>
                  ) : (
                    'Added by hand'
                  )}
                  {d.layer != null && d.totalLayers ? ` · layer ${d.layer} of ${d.totalLayers}` : ''}
                  {printing || paused ? ` · about ${forSeconds(d.etaSeconds)} left` : ''}
                </p>
                <Progress value={Math.round(job.progress)} className="mt-2" label={`${Math.round(job.progress)} per cent printed`} />
              </>
            ) : (
              <p className="text-sm text-ink-soft">{printer.state === 'idle' ? 'Ready for the next job.' : printer.state === 'error' ? d.error || d.message || 'The printer reports an error.' : printer.state === 'busy' ? d.message || 'Busy.' : ''}</p>
            )}
          </div>

          {(printing || paused) && job && (
            <div className="flex flex-wrap gap-2">
              {printing && (
                <Button size="sm" variant="secondary" loading={busy === `${printer.id}-pause`} onClick={() => onJob(`/${job.id}/pause`, {})}>
                  <Pause className="h-4 w-4" /> Pause
                </Button>
              )}
              {paused && (
                <Button size="sm" variant="secondary" loading={busy === `${printer.id}-resume`} onClick={() => onJob(`/${job.id}/resume`, {})}>
                  <Play className="h-4 w-4" /> Resume
                </Button>
              )}
              <Button size="sm" variant="ghost" loading={busy === `${printer.id}-cancel`} onClick={() => onJob(`/${job.id}/cancel`, {})}>
                Cancel job
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <Button size="sm" variant={arming ? 'dark' : 'ghost'} className={arming ? 'bg-danger text-paper hover:bg-danger' : 'text-danger'} disabled={!printer.online || busy === key} loading={busy === key} onClick={() => (arming ? void onStop().then((ok) => ok && setArming(false)) : setArming(true))}>
              <Octagon className="h-4 w-4" /> {arming ? 'Press again to stop everything' : 'Emergency stop'}
            </Button>
            {arming && (
              <Button size="sm" variant="secondary" onClick={() => setArming(false)}>
                Keep printing
              </Button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

// --- One job in the queue -----------------------------------------------------------------------------------

function JobRow({ job, data, busy, act, onTimelapse }: { job: Job; data: Dashboard; busy: string | null; act: (key: string, path: string, body?: unknown, method?: 'POST' | 'PATCH') => Promise<boolean>; onTimelapse: (job: Job) => Promise<void> }) {
  // What the maker picks for the job on this row, before it is approved or started.
  const [printerId, setPrinterId] = useState(job.printerId ?? '');
  const [profileId, setProfileId] = useState(job.profileId ?? '');
  const [gcode, setGcode] = useState(job.gcode ?? '');
  const [bedClear, setBedClear] = useState(false);
  const [askingBed, setAskingBed] = useState(false);

  const editable = job.status === 'pending' || (job.status === 'approved' && !job.bedConfirmedAt);
  const printer = data.printers.find((p) => p.id === (printerId || job.printerId)) ?? null;
  const profiles = data.profiles.filter((p) => !job.material || p.material === job.material);
  const ready = !!printer && (!!profileId || !!gcode || !editable);
  const underWay = ['dispatched', 'printing', 'paused'].includes(job.status);

  const save = () => act(`${job.id}-save`, `/api/admin/prints/${job.id}`, { printerId: printerId || null, profileId: profileId || null, gcode: gcode || null }, 'PATCH');

  return (
    <li className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-extrabold text-ink">{job.title}</p>
          <p className="text-xs leading-relaxed text-muted">
            {job.orderNumber ? (
              <>
                <Link href={`/admin/orders/${job.orderId}`} className="text-brand no-underline hover:underline">
                  Order #{job.orderNumber}
                </Link>{' '}
                · {job.buyerName} ·{' '}
              </>
            ) : (
              'Added by hand · '
            )}
            {job.material ? `${MATERIALS[job.material]?.label ?? job.material}` : ''}
            {job.color ? ` · ${colorById(job.color).label}` : ''} · queued {timeAgo(job.createdAt)}
            {job.note ? ` · “${job.note}”` : ''}
          </p>
        </div>
        <Badge tone={JOB_TONE[job.status]} dot>
          {JOB_LABEL[job.status]}
        </Badge>
      </div>

      {underWay && (
        <div className="mt-3">
          <Progress value={Math.round(job.progress)} label={`${Math.round(job.progress)} per cent printed`} />
          <p className="mt-1 text-xs text-muted">
            {job.printerName ?? 'No printer'}
            {job.layer != null && job.totalLayers ? ` · layer ${job.layer} of ${job.totalLayers}` : ''} · about {forSeconds(job.etaSeconds)} left
          </p>
        </div>
      )}

      {job.error && (
        <p className="mt-3 rounded-xl bg-warn-soft/50 px-3 py-2 text-sm leading-relaxed text-ink" role="status">
          {job.error}
        </p>
      )}

      {editable && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1">
            <span className="text-sm font-bold text-ink">Printer</span>
            <select className="field h-12 w-full py-0" value={printerId} onChange={(event) => setPrinterId(event.target.value)} aria-label="Printer for this job">
              <option value="">Choose a printer…</option>
              {data.printers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.online ? '' : ' (offline)'}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-bold text-ink">Slicing profile</span>
            <select className="field h-12 w-full py-0" value={profileId} onChange={(event) => setProfileId(event.target.value)} aria-label="Slicing profile for this job">
              <option value="">Choose a profile…</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.isDefault ? ' (usual)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-bold text-ink">Or a G-code file on the printer</span>
            <input className="field h-12 w-full" value={gcode} onChange={(event) => setGcode(event.target.value)} placeholder="box_lid.gcode" aria-label="Name of a G-code file already on the printer" list={`gcode-${job.id}`} />
          </label>
        </div>
      )}

      {askingBed && printer && editable && (
        <div className="mt-3 grid gap-4 rounded-2xl bg-bg-soft p-4 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
          <div className="bed relative aspect-[4/3] overflow-hidden rounded-xl">
            {printer.snapshotAt ? (
              <img src={`/api/admin/printers/${printer.id}/camera?v=${encodeURIComponent(printer.snapshotAt)}`} alt={`What the camera on ${printer.name} sees now`} className="absolute inset-0 h-full w-full object-contain" />
            ) : (
              <p className="absolute inset-0 grid place-items-center p-3 text-center text-xs text-muted">No camera picture from this printer.</p>
            )}
          </div>
          <div>
            <p className="text-sm font-extrabold text-ink">Look at the bed of {printer.name}.</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-soft">
              Nothing else on it, and the last print taken off? The print cannot be taken back once it has started laying plastic.
              {!printer.snapshotAt ? ' This printer sends no camera picture, so look at the bed itself.' : ''}
            </p>
            <label className="mt-3 flex items-start gap-3 text-sm font-bold text-ink">
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-brand" checked={bedClear} onChange={(event) => setBedClear(event.target.checked)} />
              <span>I can see the print bed is clear</span>
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" disabled={!bedClear || !printer.online} loading={busy === `${job.id}-start`} onClick={() => void act(`${job.id}-start`, `/api/admin/prints/${job.id}/start`, { bedClear }).then((ok) => ok && setAskingBed(false))}>
                <Play className="h-4 w-4" /> Start print
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAskingBed(false)}>
                Not now
              </Button>
            </div>
            {!printer.online && <p className="mt-2 text-xs font-bold text-danger">{printer.name} is not answering, so it cannot be started.</p>}
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {job.status === 'pending' && (
          <>
            <Button size="sm" disabled={!ready} loading={busy === `${job.id}-save`} onClick={() => void save().then((ok) => ok && act(`${job.id}-approve`, `/api/admin/prints/${job.id}/approve`, {}))}>
              <Package className="h-4 w-4" /> Approve and save
            </Button>
            <Button size="sm" variant="ghost" loading={busy === `${job.id}-cancel`} onClick={() => act(`${job.id}-cancel`, `/api/admin/prints/${job.id}/cancel`, {})}>
              Cancel job
            </Button>
          </>
        )}
        {job.status === 'approved' && !job.bedConfirmedAt && (
          <>
            <Button size="sm" disabled={!printer?.online} onClick={() => void (editable ? save() : Promise.resolve(true)).then((ok) => ok && setAskingBed(true))}>
              <Play className="h-4 w-4" /> Start…
            </Button>
            <Button size="sm" variant="ghost" loading={busy === `${job.id}-cancel`} onClick={() => act(`${job.id}-cancel`, `/api/admin/prints/${job.id}/cancel`, {})}>
              Cancel job
            </Button>
          </>
        )}
        {job.status === 'approved' && job.bedConfirmedAt && (
          <>
            <Badge tone="cool">Waiting for the bridge to take it</Badge>
            <Button size="sm" variant="ghost" loading={busy === `${job.id}-cancel`} onClick={() => act(`${job.id}-cancel`, `/api/admin/prints/${job.id}/cancel`, {})}>
              Cancel job
            </Button>
          </>
        )}
        {job.modelFileId && (
          <a href={`/api/admin/prints/${job.id}/model`} className="tap text-sm font-bold text-brand no-underline hover:underline">
            Model
          </a>
        )}
        {job.frames > 0 && (
          <Button size="sm" variant="ghost" onClick={() => void onTimelapse(job)}>
            <ListVideo className="h-4 w-4" /> Timelapse ({job.frames})
          </Button>
        )}
        {job.status === 'printing' && (
          <span className="ml-auto text-xs text-muted">
            <Cpu className="mr-1 inline h-4 w-4" aria-hidden="true" />
            Use the printer&rsquo;s card to pause, resume or stop it.
          </span>
        )}
      </div>
    </li>
  );
}

// --- A job that has ended: one line ----------------------------------------------------------------------------

function EndedJob({ job, busy, act, onTimelapse }: { job: Job; busy: string | null; act: (key: string, path: string, body?: unknown, method?: 'POST' | 'PATCH') => Promise<boolean>; onTimelapse: (job: Job) => Promise<void> }) {
  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5">
      <Badge tone={JOB_TONE[job.status]} dot>
        {JOB_LABEL[job.status]}
      </Badge>
      <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink" title={job.title}>
        {job.title}
      </span>
      {job.orderNumber && (
        <Link href={`/admin/orders/${job.orderId}`} className="text-xs font-bold text-brand no-underline hover:underline">
          Order #{job.orderNumber}
        </Link>
      )}
      {job.frames > 0 && (
        <Button size="sm" variant="ghost" onClick={() => void onTimelapse(job)}>
          <ListVideo className="h-4 w-4" /> Timelapse ({job.frames})
        </Button>
      )}
      {(job.status === 'failed' || job.status === 'cancelled') && (
        <Button size="sm" variant="secondary" loading={busy === `${job.id}-retry`} onClick={() => act(`${job.id}-retry`, `/api/admin/prints/${job.id}/retry`, {})}>
          <RotateCcw className="h-4 w-4" /> Put it back in the queue
        </Button>
      )}
      {job.error && <p className="w-full text-xs leading-relaxed text-muted">{job.error}</p>}
    </li>
  );
}
