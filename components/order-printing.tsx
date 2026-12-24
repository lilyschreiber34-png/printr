'use client';

// Printing on an order's page. For the maker (/admin/orders): the print jobs
// made from the order and how each one is doing, and the way to put a paid
// order in the print queue. For the buyer (/orders): the progress of each
// print and the timelapse the printer's camera kept of it.
import { RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Timelapse } from '@/components/timelapse';
import { Alert, Badge, Button, Card, Progress } from '@/components/ui';
import { ApiError, api, timeAgo } from '@/lib/client';
import type { Job } from '@/lib/jobs';
import { colorById, MATERIALS, MATERIAL_ORDER, type MaterialId } from '@/lib/materials';
import type { OrderProgress } from '@/lib/print-progress';
import { JOB_FOR_BUYER, JOB_LABEL, JOB_LIVE, JOB_TONE, JOB_UNDER_WAY, forSeconds } from '@/lib/printing-shared';
import type { SliceProfile } from '@/lib/profiles-shared';

const LIVE = (job: Pick<Job, 'status'>) => JOB_LIVE.includes(job.status);
const UNDER_WAY = (job: Pick<Job, 'status'>) => JOB_UNDER_WAY.includes(job.status);
/** How long between looks at a print that is under way. */
const EVERY_MS = 5000;
const reason = (caught: unknown) => (caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : 'That did not work. Try again.');

// --- The maker: the jobs of this order, and putting it in the queue ------------------------------------------

interface Dashboard {
  jobs: Job[];
}

/** `whyNot` says why the order cannot be put in the print queue at all (not paid, cancelled, gone); null when it can. */
export function OrderPrinting({ orderId, whyNot, jobs: first, printers, profiles, material }: { orderId: string; whyNot: string | null; jobs: Job[]; printers: PrinterLike[]; profiles: SliceProfile[]; material: MaterialId | null }) {
  const router = useRouter();
  // A fixed id rather than React's: this form is the only one of its kind on the page, and React's numbering of a sole-child component has been seen to differ between the server and the browser.
  const id = `print-${orderId}`;
  const [jobs, setJobs] = useState(first);
  const [printerId, setPrinterId] = useState('');
  const [profileId, setProfileId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // What the jobs were when the page was last drawn. A job that changed state may have moved the order too.
  const seen = useRef(first.map((job) => `${job.id}:${job.status}`).join('|'));

  const live = jobs.some(LIVE);

  // While one of this order's prints is waiting or under way, the dashboard's answer is read every few seconds.
  useEffect(() => {
    if (!live) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const data = await api<Dashboard>('/api/admin/prints');
          if (stopped) return;
          const mine = data.jobs.filter((job) => job.orderId === orderId);
          // A job that ended more than an hour ago is no longer in the answer; what is there is kept.
          if (mine.length) {
            setJobs(mine);
            const stamp = mine.map((job) => `${job.id}:${job.status}`).join('|');
            if (stamp !== seen.current) {
              seen.current = stamp;
              router.refresh();
            }
          }
        } catch {
          /* asking again stays quiet: the dashboard itself says when something is wrong */
        }
      }
      if (!stopped) timer = setTimeout(tick, EVERY_MS);
    };
    timer = setTimeout(tick, EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [orderId, live, router]);

  async function run(key: string, work: () => Promise<string>) {
    setBusy(key);
    setProblem(null);
    setSaid(null);
    try {
      setSaid(await work());
      // The rest of the page (to do, status, timeline) is drawn again from what changed.
      router.refresh();
    } catch (caught) {
      setProblem(reason(caught));
    } finally {
      setBusy(null);
    }
  }

  const queue = () =>
    run('queue', async () => {
      const made = await api<{ jobs: Job[] }>('/api/admin/prints', { body: { orderId, printerId: printerId || null, profileId: profileId || null, note: note.trim() || null } });
      setJobs(made.jobs);
      setPrinterId('');
      setProfileId('');
      setNote('');
      return `${made.jobs.length} job${made.jobs.length === 1 ? '' : 's'} made and put in the print queue.`;
    });

  const retry = (job: Job) =>
    run(`retry-${job.id}`, async () => {
      const again = await api<{ job: Job }>(`/api/admin/prints/${job.id}/retry`, { body: {} });
      setJobs((now) => [...now, again.job]);
      return 'Back in the queue, with the same printer and profile.';
    });

  // Only a profile for the order's material is of use; for a shop order with several materials, all are offered.
  const suited = profiles.filter((p) => !material || p.material === material);
  const groups = MATERIAL_ORDER.map((m) => ({ material: m, list: suited.filter((p) => p.material === m) })).filter((g) => g.list.length > 0);

  return (
    <div className="space-y-4">
      {problem && (
        <Alert tone="danger">
          <span className="font-bold">Not done.</span> {problem}
        </Alert>
      )}
      {said && (
        <p className="text-sm font-bold text-ok" role="status">
          {said}
        </p>
      )}

      {jobs.length > 0 && (
        <ul className="space-y-2">
          {jobs.map((job) => (
            <JobLine key={job.id} job={job} busy={busy} onRetry={() => void retry(job)} />
          ))}
        </ul>
      )}

      {whyNot && <p className="text-sm leading-relaxed text-ink-soft">{whyNot}</p>}

      {!whyNot && live && (
        <p className="text-sm leading-relaxed text-ink-soft">
          Approve the job and confirm the bed is clear on the{' '}
          <Link href="/admin/prints" className="font-bold text-brand no-underline hover:underline">
            print dashboard
          </Link>
          . A print never starts without both.
        </p>
      )}

      {!whyNot && !live && (
        <form
          className="space-y-4 border-t border-line pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void queue();
          }}
        >
          <div>
            <p className="text-sm font-extrabold text-ink">Send to a printer</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">One job for each copy in the order. Both can be left to the dashboard, where every job is approved before it starts.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor={`${id}-printer`} className="block text-sm font-bold text-ink">
                Printer
              </label>
              <select id={`${id}-printer`} className="field h-12 w-full py-0" value={printerId} onChange={(event) => setPrinterId(event.target.value)}>
                <option value="">Choose later…</option>
                {printers.map((printer) => (
                  <option key={printer.id} value={printer.id}>
                    {printer.name}
                    {printer.online ? '' : ' (offline)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${id}-profile`} className="block text-sm font-bold text-ink">
                Slicing profile
              </label>
              <select id={`${id}-profile`} className="field h-12 w-full py-0" value={profileId} onChange={(event) => setProfileId(event.target.value)}>
                <option value="">Choose later…</option>
                {groups.map((group) => (
                  <optgroup key={group.material} label={MATERIALS[group.material].label}>
                    {group.list.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                        {profile.isDefault ? ' (usual)' : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${id}-note`} className="block text-sm font-bold text-ink">
              Note for the job <span className="font-semibold text-muted">(optional)</span>
            </label>
            <input id={`${id}-note`} className="field" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="Print it the slow way up, brim side down" />
          </div>
          <Button type="submit" loading={busy === 'queue'}>
            Add to the print queue
          </Button>
        </form>
      )}
    </div>
  );
}

interface PrinterLike {
  id: string;
  name: string;
  online: boolean;
}

function JobLine({ job, busy, onRetry }: { job: Job; busy: string | null; onRetry: () => void }) {
  const going = job.status === 'printing' || job.status === 'paused';
  return (
    <li className="rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-sm font-extrabold text-ink">{job.title.replace(/^#\d+\s+/, '')}</p>
        <Badge tone={JOB_TONE[job.status]} dot>
          {JOB_LABEL[job.status]}
        </Badge>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        {[
          job.material ? (MATERIALS[job.material]?.label ?? job.material) : '',
          job.color ? colorById(job.color).label : '',
          job.printerName ?? 'No printer chosen yet',
          job.profileName ?? (job.gcode ? `G-code file on the printer: ${job.gcode}` : 'No slicing profile chosen yet'),
          `added ${timeAgo(job.createdAt)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {job.note && <p className="mt-1 text-xs leading-relaxed text-ink-soft">Note: {job.note}</p>}
      {UNDER_WAY(job) && (
        <div className="mt-3">
          <Progress value={Math.round(job.progress)} label={`${Math.round(job.progress)} per cent printed`} />
          <p className="mt-1 text-xs text-muted">
            {[job.layer != null && job.totalLayers ? `layer ${job.layer} of ${job.totalLayers}` : '', going && job.etaSeconds != null ? `about ${forSeconds(job.etaSeconds)} left` : ''].filter(Boolean).join(' · ')}
          </p>
        </div>
      )}
      {job.error && <p className="mt-3 rounded-xl bg-warn-soft/50 px-3 py-2 text-sm leading-relaxed text-ink">{job.error}</p>}
      {job.status === 'approved' && job.bedConfirmedAt && <p className="mt-2 text-xs text-muted">Waiting for the bridge program to take it to the printer.</p>}
      {(job.status === 'failed' || job.status === 'cancelled') && (
        <div className="mt-3">
          <Button size="sm" variant="secondary" loading={busy === `retry-${job.id}`} onClick={onRetry}>
            <RotateCcw className="h-4 w-4" /> Print it again
          </Button>
        </div>
      )}
    </li>
  );
}

// --- The buyer: how far along each print is, and the timelapse ---------------------------------------------

export function OrderProgress({ orderId, initial, active }: { orderId: string; initial: OrderProgress; active: boolean }) {
  const [data, setData] = useState(initial);
  const live = data.jobs.some((job) => JOB_LIVE.includes(job.status));

  // While a print is waiting or under way, it is asked for every few seconds. Nothing is asked in a background tab.
  useEffect(() => {
    if (!active || !live) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const next = await api<OrderProgress>(`/api/orders/${orderId}/print`);
          if (!stopped) setData(next);
        } catch {
          /* asking again stays quiet */
        }
      }
      if (!stopped) timer = setTimeout(tick, EVERY_MS);
    };
    timer = setTimeout(tick, EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [orderId, active, live]);

  // The last pictures of a print can arrive just after it ends, so one more look follows it.
  useEffect(() => {
    if (!active || live) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void api<OrderProgress>(`/api/orders/${orderId}/print`, { signal: controller.signal }).then(setData).catch(() => {}), EVERY_MS);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [orderId, active, live]);

  if (data.jobs.length === 0 && data.frames.length === 0) return null;
  const printing = data.jobs.some((job) => job.status === 'printing' || job.status === 'paused' || job.status === 'dispatched');

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-xl font-extrabold text-ink">Printing</h2>
      <ul className="mt-3 space-y-3">
        {data.jobs.map((job) => (
          <li key={job.id} className="rounded-xl bg-surface-2 px-4 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="min-w-0 text-sm font-extrabold text-ink">{job.label}</p>
              <p className="text-xs font-bold text-ink-soft">{JOB_FOR_BUYER[job.status]}</p>
            </div>
            {(job.status === 'printing' || job.status === 'paused') && (
              <>
                <Progress value={job.progress} className="mt-2" label={`${job.progress} per cent printed`} />
                <p className="mt-1 text-xs text-muted">
                  {job.progress}%
                  {job.etaSeconds != null ? ` · about ${forSeconds(job.etaSeconds)} left` : ''}
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
      {data.frames.length > 1 && (
        <div className="mt-5">
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-muted">Timelapse of your print</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">{printing ? 'Pictures from the printer’s camera arrive while it prints.' : 'Taken by the printer’s camera while your item was made.'}</p>
          <Timelapse className="mt-3" frames={data.frames.map((frame) => frame.url)} title="Your print" />
        </div>
      )}
    </Card>
  );
}
