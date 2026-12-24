// How the printing of an order is going, for the order page: each job's
// progress in a few words, and the pictures kept for the timelapse. Asked for
// by the page when it is drawn and by the browser every few seconds after.
import { framesForJob, jobsForOrder, type Job } from './jobs';
import type { Order } from './orders';

/** What the buyer is told about a job: enough to follow it, and nothing about the maker's setup. */
export interface JobBrief {
  id: string;
  /** The job's title without the order number and the order's own title in front of it. */
  label: string;
  status: Job['status'];
  progress: number;
  layer: number | null;
  totalLayers: number | null;
  etaSeconds: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TimelapseFrame {
  idx: number;
  /** A sized copy of the picture, served by /api/files, which lets only the owner and the maker see it. */
  url: string;
  at: string | null;
}

export interface OrderProgress {
  jobs: JobBrief[];
  frames: TimelapseFrame[];
  now: string;
}

/** The job's title as the buyer reads it: "Wiggle snake · Orange, 18 cm", or "Your item, copy 2 of 3". */
function labelFor(job: Job, order: Pick<Order, 'kind' | 'title'>): string {
  const text = job.title.replace(/^#\d+\s+/, '');
  const copy = /\((\d+) of (\d+)\)$/.exec(text);
  if (order.kind === 'custom') return copy ? `Your item, copy ${copy[1]} of ${copy[2]}` : 'Your item';
  return copy ? `${text.slice(0, copy.index).replace(/[ ·]+$/, '')}, copy ${copy[1]} of ${copy[2]}` : text;
}

export async function orderProgress(order: Pick<Order, 'id' | 'kind' | 'title'>): Promise<OrderProgress> {
  const jobs = await jobsForOrder(order.id);
  const brief: JobBrief[] = [];
  const frames: TimelapseFrame[] = [];
  for (const job of jobs) {
    brief.push({
      id: job.id,
      label: labelFor(job, order),
      status: job.status,
      progress: Math.round(job.progress),
      layer: job.layer,
      totalLayers: job.totalLayers,
      etaSeconds: job.etaSeconds,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    });
    for (const frame of await framesForJob(job.id)) frames.push({ idx: frames.length, url: `/api/files/${frame.fileId}?w=640`, at: frame.capturedAt });
  }
  return { jobs: brief, frames, now: new Date().toISOString() };
}
