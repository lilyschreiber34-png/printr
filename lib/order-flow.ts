// The road an order travels, and what may follow what. Nothing here touches
// the database, so the browser can use it too (the maker's status controls).

/** Cancelled is a side exit. */
export const STATUS_FLOW = ['submitted', 'designing', 'awaiting_approval', 'queued', 'printing', 'quality_check', 'shipped', 'delivered'] as const;

export type OrderStatus = (typeof STATUS_FLOW)[number] | 'cancelled';

/** What may follow what. Joining `queued` also needs the order to be paid for. */
export const NEXT: Record<OrderStatus, OrderStatus[]> = {
  submitted: ['designing', 'awaiting_approval', 'queued', 'cancelled'],
  designing: ['awaiting_approval', 'cancelled'],
  awaiting_approval: ['queued', 'designing', 'cancelled'],
  queued: ['printing', 'cancelled'],
  // A print that is stopped before it finishes goes back in the queue to be made again.
  printing: ['quality_check', 'queued', 'cancelled'],
  quality_check: ['shipped', 'queued', 'cancelled'],
  shipped: ['delivered', 'cancelled'],
  delivered: ['cancelled'],
  cancelled: [],
};

export const STATUS_LABEL: Record<OrderStatus, string> = {
  submitted: 'Submitted',
  designing: 'Designing',
  awaiting_approval: 'Awaiting approval',
  queued: 'Queued',
  printing: 'Printing',
  quality_check: 'Quality check',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

/** One line for the buyer on what is happening. */
export const STATUS_NOTE: Record<OrderStatus, string> = {
  submitted: 'We have your request. A maker will look at it and start on the model.',
  designing: 'A maker is modelling your part from your photos and measurements.',
  awaiting_approval: 'Your design and price are ready. Look at the model and approve them to go ahead.',
  queued: 'Paid. Your print is in the queue and starts when a printer is free and its bed is clear.',
  printing: 'Your item is being printed. The timelapse is saved with your order.',
  quality_check: 'Printing is finished. We are checking the layers, the size and the finish.',
  shipped: 'Your order is on its way. Follow it with the tracking number.',
  delivered: 'Delivered. Thank you.',
  cancelled: 'This order was cancelled.',
};

/** Where an order is on the road, 0 for Submitted up to the last step. Cancelled is off the road: -1. */
export function statusStep(status: OrderStatus): number {
  return STATUS_FLOW.findIndex((s) => s === status);
}

/** One line for the maker on why a move is not allowed, or null when it is. */
export function moveProblem(from: OrderStatus, to: OrderStatus, paid: boolean): string | null {
  if (from === to) return 'It is already there.';
  if (!NEXT[from].includes(to)) return `An order cannot go from ${STATUS_LABEL[from].toLowerCase()} to ${STATUS_LABEL[to].toLowerCase()}.`;
  if (to === 'queued' && !paid) return 'An order cannot join the print queue before it is paid for.';
  return null;
}
