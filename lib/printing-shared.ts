// The names of things in the print workshop, in one place the browser can use
// as well as the server: what a printer is running, how a printer or a job is
// doing, what an alert is about, and how each of those is shown.

export type PrinterKind = 'octoprint' | 'moonraker' | 'prusalink' | 'simulator';

export const PRINTER_KIND_LABEL: Record<PrinterKind, string> = {
  octoprint: 'OctoPrint',
  moonraker: 'Moonraker (Klipper)',
  prusalink: 'PrusaLink',
  simulator: 'Simulated printer',
};

export type PrinterState = 'offline' | 'idle' | 'printing' | 'paused' | 'error' | 'busy';

export const PRINTER_STATE_LABEL: Record<PrinterState, string> = {
  offline: 'Offline',
  idle: 'Ready',
  printing: 'Printing',
  paused: 'Paused',
  error: 'Error',
  busy: 'Busy',
};

/** Which badge each state of a printer wears. */
export const PRINTER_STATE_TONE: Record<PrinterState, 'neutral' | 'ok' | 'brand' | 'warn' | 'danger' | 'cool'> = {
  offline: 'neutral',
  idle: 'ok',
  printing: 'brand',
  paused: 'warn',
  error: 'danger',
  busy: 'cool',
};

export type JobStatus = 'pending' | 'approved' | 'dispatched' | 'printing' | 'paused' | 'completed' | 'failed' | 'cancelled';

/** Jobs still in play: waiting, starting, or on a printer. */
export const JOB_LIVE: JobStatus[] = ['pending', 'approved', 'dispatched', 'printing', 'paused'];
/** Jobs the printer has taken: the bridge is starting them, or they are being printed. */
export const JOB_UNDER_WAY: JobStatus[] = ['dispatched', 'printing', 'paused'];

export const JOB_LABEL: Record<JobStatus, string> = {
  pending: 'To approve',
  approved: 'Approved',
  dispatched: 'Starting',
  printing: 'Printing',
  paused: 'Paused',
  completed: 'Printed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** The same, in the words the buyer is given. They never see the maker's approving and bed-checking. */
export const JOB_FOR_BUYER: Record<JobStatus, string> = {
  pending: 'In the print queue',
  approved: 'Checked over, waiting for a printer',
  dispatched: 'Starting',
  printing: 'Printing now',
  paused: 'Paused for a moment',
  completed: 'Printed',
  failed: 'Stopped before it finished; it will be printed again',
  cancelled: 'Not printed',
};

/** Which badge each state of a job wears. */
export const JOB_TONE: Record<JobStatus, 'neutral' | 'ok' | 'brand' | 'warn' | 'danger' | 'cool'> = {
  pending: 'neutral',
  approved: 'cool',
  dispatched: 'cool',
  printing: 'brand',
  paused: 'warn',
  completed: 'ok',
  failed: 'danger',
  cancelled: 'neutral',
};

export type AlertKind = 'printer_error' | 'temp_high' | 'temp_low' | 'offline' | 'stalled' | 'print_failed';
export type AlertSeverity = 'info' | 'warning' | 'critical';

export const ALERT_LABEL: Record<AlertKind, string> = {
  printer_error: 'Printer error',
  temp_high: 'Too hot',
  temp_low: 'Not heating',
  offline: 'No answer',
  stalled: 'Not moving',
  print_failed: 'Print failed',
};

/** A length of time in a few words: "1 h 20 min", "25 min", "under a minute". */
export function forSeconds(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '';
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** A temperature with its target: "215 / 215 °C", or just what it is when nothing is aimed at. */
export function degrees(actual: number | null | undefined, target?: number | null): string {
  if (actual == null) return '—';
  return `${Math.round(actual)}${target ? ` / ${Math.round(target)}` : ''} °C`;
}
