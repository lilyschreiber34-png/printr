// What the app does with what the bridge says about its printers: keep the
// printers' state, read each report for trouble and raise or clear alerts,
// bring the job on each printer along, and say how often to send pictures.
import { dashboardWatching, serves, snapshotPlan, timelapseEverySeconds, type Bridge } from './bridge';
import { applyPrintEvent, claimCommands, syncJobFromPrinter, type JobCommand } from './jobs';
import { LIMITS, applyReport, cleanReport, judgeReport, printerById, raiseAlert, resolveAlerts, stalledMinutes, type AlertKind, type PrinterReport } from './printers';

/** One printer as the bridge describes it: `printer` is the id the shop gave it. */
export interface ReportItem {
  printer: unknown;
  state?: unknown;
  detail?: unknown;
  event?: unknown;
  /** The job the bridge believes is on the printer, when it knows. */
  jobId?: unknown;
}

export interface ReportOutcome {
  /** True when the maker's dashboard was open a moment ago. */
  watching: boolean;
  /** Per printer: how often to send a camera picture, or null for never. */
  snapshots: Record<string, number | null>;
  /** Per printer: how often to keep a picture for the timelapse, or null when not printing for the shop. */
  timelapse: Record<string, number | null>;
  /** Printer ids the bridge spoke for that this shop does not know, or that belong to another bridge. */
  unknown: string[];
  /** What the maker has asked of these printers, handed over once. */
  commands: JobCommand[];
}

export async function acceptReports(bridge: Bridge, items: ReportItem[]): Promise<ReportOutcome> {
  const outcome: ReportOutcome = { watching: await dashboardWatching(), snapshots: {}, timelapse: {}, unknown: [], commands: [] };
  for (const item of items) {
    const id = typeof item.printer === 'string' ? item.printer.slice(0, 40) : '';
    const printer = id ? await printerById(id) : null;
    if (!printer || !serves(printer, bridge)) {
      if (id) outcome.unknown.push(id);
      continue;
    }
    const report = cleanReport({ state: item.state, detail: item.detail, event: item.event });
    const moved = typeof report.detail?.progress === 'number' && report.detail.progress !== printer.detail.lastProgress;
    const now = await applyReport(printer, report);
    const verdict = judgeReport(now, report);
    for (const trouble of verdict.raise) await raiseAlert({ printerId: printer.id, jobId: printer.jobId, ...trouble });

    // What is fine again: whatever the report says is no longer wrong, a printer that was gone and
    // is back, and a print that has moved on from standing still or has simply ended.
    const fine = new Set<AlertKind>(verdict.resolve);
    if (printer.state === 'offline' && report.state) fine.add('offline');
    if (moved || report.state !== 'printing') fine.add('stalled');
    const still = stalledMinutes(now.detail);
    if (report.state === 'printing' && still >= LIMITS.stalledMinutes) {
      await raiseAlert({ printerId: printer.id, jobId: printer.jobId, kind: 'stalled', severity: 'warning', message: `${printer.name}: the print has not moved forward for ${Math.floor(still)} minutes.` });
      fine.delete('stalled');
    }
    if (fine.size) await resolveAlerts({ printerId: printer.id, kinds: [...fine] });

    await syncJobFromPrinter(now, report);
    if (report.event) await applyPrintEvent(now, report.event, typeof item.jobId === 'string' ? item.jobId : undefined);

    outcome.snapshots[printer.id] = snapshotPlan(outcome.watching, now.state).everySeconds;
    outcome.timelapse[printer.id] = now.jobId && now.state === 'printing' ? timelapseEverySeconds(now.detail.etaSeconds ?? null) : null;
  }
  outcome.commands = await claimCommands(bridge.id);
  return outcome;
}

/** A report put into the shape the checks above read, for anything that shows or logs one. */
export function reportOf(item: ReportItem): PrinterReport {
  return cleanReport({ state: item.state, detail: item.detail, event: item.event });
}
