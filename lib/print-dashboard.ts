// Everything the print dashboard shows, gathered in one place: the dashboard
// page and the route the page keeps asking use the same answer.
import { noteDashboardVisit } from './bridge';
import { expireCommands, listJobs } from './jobs';
import { listAlerts, listPrinters, sweepPrinters } from './printers';
import { listProfiles } from './profiles';

export interface PrintDashboardData {
  ok: true;
  printers: Awaited<ReturnType<typeof listPrinters>>;
  jobs: Awaited<ReturnType<typeof listJobs>>;
  alerts: Awaited<ReturnType<typeof listAlerts>>;
  profiles: Awaited<ReturnType<typeof listProfiles>>;
  now: string;
}

/**
 * The printers and what they are doing, the queue, the open alerts and the
 * profiles. Jobs still in play come with those that ended in the last hour,
 * so a print that just came off stays in sight; `all` asks for every job.
 * Asking also says that somebody is watching (so cameras send more often) and
 * gives up on bridges and printers that have gone quiet.
 */
export async function printDashboard(options: { all?: boolean } = {}): Promise<PrintDashboardData> {
  // Said first, and waited for: on a hosted shop nothing may be left for after the answer has gone out.
  await noteDashboardVisit();
  await sweepPrinters();
  await expireCommands();
  const [printers, jobs, alerts, profiles] = await Promise.all([listPrinters(), listJobs(options.all ? { active: false, limit: 200 } : { limit: 60, recentMinutes: 60 }), listAlerts({ limit: 30 }), listProfiles()]);
  return { ok: true, printers, jobs, alerts, profiles, now: new Date().toISOString() };
}

/** The workshop in a line, for the maker's front page. */
export async function printingSummary(): Promise<{ printers: number; online: number; busy: number; toApprove: number; alerts: number }> {
  await sweepPrinters();
  const [printers, jobs, alerts] = await Promise.all([listPrinters(), listJobs({ limit: 60 }), listAlerts({ open: true, limit: 30 })]);
  return {
    printers: printers.length,
    online: printers.filter((p) => p.online).length,
    busy: printers.filter((p) => p.state === 'printing' || p.state === 'paused').length,
    toApprove: jobs.filter((j) => j.status === 'pending').length,
    alerts: alerts.length,
  };
}
