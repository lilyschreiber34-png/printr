// What the bridge on the maker's computer says about its printers. It calls
// this every few seconds with everything it has learned, and takes back what
// the maker has asked of those printers. Nothing here reaches a printer: the
// bridge is the only thing that talks to them.
import { type NextRequest } from 'next/server';
import { json, list, readJson } from '@/lib/api';
import { bridgeAuth, serves } from '@/lib/bridge';
import { acceptReports, type ReportItem } from '@/lib/bridge-reports';
import { limitKey, rateLimit } from '@/lib/signals';
import { listPrinters } from '@/lib/printers';

export async function POST(request: NextRequest) {
  const bridge = await bridgeAuth(request);
  if (!bridge) return json({ error: 'This bridge token is not accepted.' }, 401);
  if (!(await rateLimit(limitKey('bridge-report', bridge.id), 1800, 60))) return json({ error: 'Too many reports. Wait a moment.' }, 429);
  const body = await readJson(request);
  const outcome = await acceptReports(bridge, list(body.printers).slice(0, 40) as ReportItem[]);
  // A bridge says hello when it starts, and is told which printers are its business, and what the
  // shop believes is on each: a bridge that restarts mid-print then knows which job to speak for.
  const served = body.hello === true ? (await listPrinters()).filter((printer) => serves(printer, bridge)).map((printer) => ({ id: printer.id, name: printer.name, kind: printer.kind, jobId: printer.jobId })) : undefined;
  return json({ ok: true, now: new Date().toISOString(), ...outcome, served });
}
