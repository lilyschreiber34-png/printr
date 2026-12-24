// What the bridge endpoints and the maker's print routes share: who the bridge
// is, and whether anyone is looking at the dashboard right now.
import type { NextRequest } from 'next/server';
import { getDb } from '@/db';
import { bridgeByToken, type Printer } from './printers';
import { requestSignals } from './signals';

export interface Bridge {
  id: string;
  name: string;
}

/** The bridge connection behind a request, found by the token it presents. */
export async function bridgeAuth(request: NextRequest | Request): Promise<Bridge | null> {
  const header = request.headers.get('authorization') ?? '';
  const secret = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (!secret) return null;
  const signals = await requestSignals().catch(() => null);
  return bridgeByToken(secret, signals?.ipHash ?? null);
}

/** Whether a bridge may speak for a printer, in one place. */
export function serves(printer: Printer, bridge: Bridge): boolean {
  return !printer.bridgeId || printer.bridgeId === bridge.id;
}

// --- Who is watching -------------------------------------------------------------------

const WATCHING_KEY = 'dashboard_seen_at';
const WATCHING_FOR_MS = 25_000;

/**
 * Called whenever the dashboard asks for the state of the printers. Kept in the
 * database rather than in the memory of the server: on a hosted shop the bridge's
 * next report may well be answered by a different copy of the server. It only
 * decides how often cameras send pictures, so if it cannot be noted, life goes on.
 */
export async function noteDashboardVisit(): Promise<void> {
  try {
    const db = await getDb();
    await db.query(`insert into settings (key, value) values ($1, to_jsonb(now())) on conflict (key) do update set value = excluded.value, updated_at = now()`, [WATCHING_KEY]);
  } catch {
    // Not noted: the cameras simply keep their usual pace.
  }
}

/** True when the dashboard was open a moment ago, so cameras should send pictures more often. */
export async function dashboardWatching(): Promise<boolean> {
  try {
    const db = await getDb();
    const { rows } = await db.query<{ value: string }>('select value from settings where key = $1', [WATCHING_KEY]);
    const seen = rows[0] ? Date.parse(rows[0].value) : Number.NaN;
    return Number.isFinite(seen) && Date.now() - seen < WATCHING_FOR_MS;
  } catch {
    return false;
  }
}

/**
 * How often a camera should send a picture: every couple of seconds while the
 * maker is watching, otherwise rarely, or never for a printer doing nothing.
 */
export function snapshotPlan(watching: boolean, state: Printer['state']): { everySeconds: number | null } {
  if (state === 'offline') return { everySeconds: null };
  if (watching) return { everySeconds: 3 };
  return { everySeconds: state === 'printing' || state === 'paused' ? 15 : 120 };
}

/** How often a picture is kept for the timelapse, so a print comes to about 240 frames whatever its length. */
export function timelapseEverySeconds(etaSeconds: number | null): number {
  return Math.max(8, Math.min(60, Math.round((etaSeconds ?? 1800) / 240)));
}
