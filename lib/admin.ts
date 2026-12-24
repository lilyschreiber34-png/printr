// Helpers for the maker's API routes: who is allowed, and what the overview
// page counts up.
import { getSession, isMaker, type User } from './auth';
import { makerInbox } from './chat';
import { orderCounts, type OrderStatus } from './orders';

/** Either the maker a route acts for, or the refusal to send back. */
export type MakerAccess = { user: User } | { error: string; status: number };

/**
 * A maker, fully signed in, with the second factor set up. Anything else is
 * refused: the admin routes can start printers and move money.
 */
export async function makerForApi(): Promise<MakerAccess> {
  const session = await getSession();
  if (!session || session.mfaPending) return { error: 'Sign in first.', status: 401 };
  if (!isMaker(session.user)) return { error: 'Not allowed.', status: 403 };
  if (!session.user.twoFactor) return { error: 'Set up two-factor login first, on the security page.', status: 403 };
  return { user: session.user };
}

/** The refusal as the response the route returns. */
export function refuse(access: { error: string; status: number }): Response {
  return Response.json({ error: access.error }, { status: access.status, headers: { 'cache-control': 'no-store' } });
}

export interface Overview {
  counts: Record<OrderStatus, number>;
  /** Conversations with a message from a buyer not read yet. */
  unreadMessages: number;
  /** Orders where the next move is the maker's: new requests, designs to make. */
  toWorkOn: number;
  /** Paid and waiting for a printer or a check. */
  inTheWorkshop: number;
}

export async function adminOverview(): Promise<Overview> {
  const [counts, inbox] = await Promise.all([orderCounts(), makerInbox()]);
  return {
    counts,
    unreadMessages: inbox.length,
    toWorkOn: counts.submitted + counts.designing,
    inTheWorkshop: counts.queued + counts.printing + counts.quality_check,
  };
}
