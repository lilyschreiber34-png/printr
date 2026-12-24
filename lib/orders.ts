// Orders. A custom request and a shop purchase are both one row that moves
// from Submitted to Delivered, or to Cancelled. A status changes only through
// this file, so the rules of what may follow what, and who is told, live here.

import { fromJson, getDb, jsonb, type Row, type Sql } from '@/db';
import { isMaker, type User } from './auth';
import { describeOptions, factsOfMesh, getProductById, normalizeOptions, productMaterials, resolveProduct, type Product, type ProductOptions, type ResolvedProduct } from './catalog';
import { fittingScale } from './catalog-shared';
import { buildPart, getTemplate, scaleOf } from './cad/parts';
import { systemNote } from './chat';
import { cleanDesignInput, insertDesign, type DesignInput } from './designs';
import { designReadyEmail, makerOrderEmail, orderConfirmedEmail, requestReceivedEmail, shippedEmail, statusEmail } from './email';
import { fileMeta } from './files';
import { isUuid, newId } from './ids';
import { NEXT, STATUS_FLOW, STATUS_LABEL, STATUS_NOTE, statusStep, type OrderStatus } from './order-flow';
import { colorById, isMaterialId, MATERIALS, type MaterialId } from './materials';
import { notify, notifyMakers } from './notify';
import { refundPayment } from './payments';
import { shippingFor, type Quote, type ShapeFacts } from './pricing';
import { checkRules } from './rules';
import { carrierById, cleanTrackingNumber, trackingLink, trackingProblem } from './shipping';
import { getSettings, offeredMaterials, priced, type ShopSettings } from './settings';
import { clamp, cleanText, formatMoney } from './validation';

// --- Statuses ------------------------------------------------------------------
// The road itself (which status may follow which) is written once, in
// order-flow.ts, so the maker's controls in the browser can check against it too.
// The names are passed on here because the rest of the server already asks for them here.
export { STATUS_FLOW, STATUS_LABEL, STATUS_NOTE, statusStep };
export type { OrderStatus };

export type PaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'partially_refunded';

// --- Shapes --------------------------------------------------------------------

export interface OrderItem {
  productId: string;
  name: string;
  slug: string | null;
  category: 'fun' | 'part';
  quantity: number;
  /** Each, as charged. */
  unitCents: number;
  /** The measurements, scale, material and colour that were chosen, and the size it came to. */
  options: Record<string, unknown>;
  summary: string;
}

export interface ShipTo {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
}

/** What the buyer tells us about a part, and the draft they started from. */
export interface CustomRequest {
  type: 'fun' | 'part';
  title: string;
  description: string;
  /** Photos, as file ids, in the order they were added. */
  files: string[];
  /** Which sides of the part the photos show. */
  angles: string[];
  rulerConfirmed: boolean;
  measurements: string;
  /** What it is, what it fits into, what it does. */
  use: string;
  heat: string;
  load: string;
  /** Uses the buyer agreed to. An order is refused while this is not empty. */
  safetyUses: string[];
  safetyConfirmed: boolean;
  shape: string | null;
  params: Record<string, unknown>;
  scale: number;
  material: MaterialId;
  color: string;
  quantity: number;
  /** Rough size in mm, when there was no model to measure. */
  size: { length: number; width: number; height: number } | null;
}

export interface Estimate {
  perItemCents: number;
  /** Everything but shipping: the items and the order fees. */
  itemsCents: number;
  shippingCents: number;
  totalCents: number;
  grams: number;
  hours: number;
  /** 'model': measured from the draft. 'size': worked out from the size the buyer gave. */
  basis: 'model' | 'size';
  validUntil: string;
}

export interface RefundEntry {
  amountCents: number;
  at: string;
  reason: string;
  stripeRefundId: string | null;
}

export interface Order {
  id: string;
  number: number;
  buyerId: string;
  buyerName: string;
  buyerEmail: string;
  kind: 'product' | 'custom';
  title: string;
  items: OrderItem[];
  request: CustomRequest | null;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  breakdown: {
    estimate?: Estimate;
    /** The maker's price, once set. */
    final?: { itemsCents: number; shippingCents: number; totalCents: number; validUntil: string; designId?: string };
    /** What the word list flagged for the maker to look at. */
    flags?: string[];
  };
  quoteCents: number | null;
  quoteNote: string | null;
  approvedDesignId: string | null;
  approvedAt: string | null;
  shipTo: ShipTo | null;
  noteToMaker: string | null;
  email: string;
  stripeCheckoutId: string | null;
  stripePaymentIntent: string | null;
  paidAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  carrier: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  refund: { entries: RefundEntry[] } | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderEvent {
  id: string;
  status: OrderStatus | null;
  title: string;
  body: string | null;
  byUserId: string | null;
  internal: boolean;
  createdAt: string;
}

/** Why something was refused, and which field it concerns when it is one field. */
export type Failure = { ok: false; error: string; field?: string };

export type OrderResult = { ok: true; order: Order } | Failure;
/** The result of checking a value: the cleaned value, or why it was refused. */
export type Check<T> = { ok: true; value: T } | Failure;

function fail(error: string, field?: string): Failure {
  return { ok: false, error, field };
}

/** True while nothing has printed, which is when an order can still be cancelled outright. */
export function notPrintingYet(order: Order): boolean {
  return ['submitted', 'designing', 'awaiting_approval', 'queued'].includes(order.status);
}

// --- Reading -------------------------------------------------------------------

const SELECT_ORDER = 'select o.*, u.name as buyer_name, u.email as buyer_email from orders o join users u on u.id = o.buyer_id';

function mapOrder(row: Row): Order {
  const request = fromJson<Partial<CustomRequest>>(row.request, {});
  const size = request.size;
  return {
    id: String(row.id),
    number: Number(row.number),
    buyerId: String(row.buyer_id),
    buyerName: String(row.buyer_name ?? ''),
    buyerEmail: String(row.buyer_email ?? row.email ?? ''),
    kind: row.kind === 'custom' ? 'custom' : 'product',
    title: String(row.title),
    items: fromJson<OrderItem[]>(row.items, []),
    request:
      row.kind === 'custom'
        ? {
            type: request.type === 'part' ? 'part' : 'fun',
            title: String(request.title ?? ''),
            description: String(request.description ?? ''),
            files: Array.isArray(request.files) ? request.files.filter((f) => typeof f === 'string') : [],
            angles: Array.isArray(request.angles) ? request.angles.filter((a) => typeof a === 'string') : [],
            rulerConfirmed: request.rulerConfirmed === true,
            measurements: String(request.measurements ?? ''),
            use: String(request.use ?? ''),
            heat: String(request.heat ?? ''),
            load: String(request.load ?? ''),
            safetyUses: Array.isArray(request.safetyUses) ? request.safetyUses.filter((s) => typeof s === 'string') : [],
            safetyConfirmed: request.safetyConfirmed === true,
            shape: typeof request.shape === 'string' ? request.shape : null,
            params: request.params && typeof request.params === 'object' ? request.params : {},
            scale: Number(request.scale) || 1,
            material: isMaterialId(request.material) ? request.material : 'pla',
            color: colorById(typeof request.color === 'string' ? request.color : null).id,
            quantity: Math.max(1, Number(request.quantity) || 1),
            size: size && typeof size === 'object' ? { length: Number(size.length) || 0, width: Number(size.width) || 0, height: Number(size.height) || 0 } : null,
          }
        : null,
    status: row.status as OrderStatus,
    paymentStatus: row.payment_status as PaymentStatus,
    subtotalCents: Number(row.subtotal_cents) || 0,
    shippingCents: Number(row.shipping_cents) || 0,
    totalCents: Number(row.total_cents) || 0,
    breakdown: fromJson<Order['breakdown']>(row.breakdown, {}),
    quoteCents: row.quote_cents == null ? null : Number(row.quote_cents),
    quoteNote: (row.quote_note as string | null) ?? null,
    approvedDesignId: (row.approved_design_id as string | null) ?? null,
    approvedAt: (row.approved_at as string | null) ?? null,
    // A custom request has no address until the buyer is paying: the empty default reads as none.
    shipTo: mapShipTo(row.ship_to),
    noteToMaker: (row.note_to_maker as string | null) ?? null,
    email: String(row.email ?? ''),
    stripeCheckoutId: (row.stripe_checkout_id as string | null) ?? null,
    stripePaymentIntent: (row.stripe_payment_intent as string | null) ?? null,
    paidAt: (row.paid_at as string | null) ?? null,
    shippedAt: (row.shipped_at as string | null) ?? null,
    deliveredAt: (row.delivered_at as string | null) ?? null,
    cancelledAt: (row.cancelled_at as string | null) ?? null,
    cancelReason: (row.cancel_reason as string | null) ?? null,
    carrier: (row.carrier as string | null) ?? null,
    trackingNumber: (row.tracking_number as string | null) ?? null,
    trackingUrl: (row.tracking_url as string | null) ?? null,
    refund: fromJson<Order['refund']>(row.refund, null),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/** The address as stored, or null when none has been given yet. */
function mapShipTo(raw: unknown): ShipTo | null {
  const saved = fromJson<Partial<ShipTo> | null>(raw, null);
  if (!saved || typeof saved.line1 !== 'string' || !saved.line1) return null;
  const text = (value: unknown) => String(value ?? '');
  return { name: text(saved.name), line1: text(saved.line1), line2: text(saved.line2), city: text(saved.city), region: text(saved.region), postalCode: text(saved.postalCode), country: text(saved.country) };
}

export async function orderById(id: string): Promise<Order | null> {
  if (!isUuid(id)) return null;
  const db = await getDb();
  const { rows } = await db.query(`${SELECT_ORDER} where o.id = $1`, [id]);
  return rows[0] ? mapOrder(rows[0]) : null;
}

/** An order for the person asking: their own, or any order for a maker. Null otherwise. */
export async function orderFor(user: Pick<User, 'id' | 'role' | 'bannedAt'>, id: string): Promise<Order | null> {
  if (!isUuid(id) || user.bannedAt) return null;
  const order = await orderById(id);
  return order && (isMaker(user) || order.buyerId === user.id) ? order : null;
}

/**
 * An order named either way a person can write it: its id, or its number as
 * in the emails (#1042). Null when it is not there, or not theirs to see.
 */
export async function findOrderFor(user: Pick<User, 'id' | 'role' | 'bannedAt'>, reference: string): Promise<Order | null> {
  if (user.bannedAt) return null;
  const byNumber = /^\d{1,9}$/.test(reference) ? await orderFor(user, (await orderByNumber(Number(reference)))?.id ?? '') : null;
  return byNumber ?? orderFor(user, reference);
}

async function orderByNumber(number: number): Promise<Order | null> {
  const db = await getDb();
  const { rows } = await db.query(`${SELECT_ORDER} where o.number = $1`, [number]);
  return rows[0] ? mapOrder(rows[0]) : null;
}

export async function listOrdersForBuyer(buyerId: string): Promise<Order[]> {
  const db = await getDb();
  const { rows } = await db.query(`${SELECT_ORDER} where o.buyer_id = $1 order by o.created_at desc limit 100`, [buyerId]);
  return rows.map(mapOrder);
}

export interface MakerOrder extends Order {
  /** Messages from the buyer not read yet. */
  unread: number;
}

/** The maker's list: what needs them first, then the newest. */
export async function listOrdersForMakers(options: { status?: OrderStatus | 'active'; search?: string } = {}): Promise<MakerOrder[]> {
  const db = await getDb();
  const where: string[] = [];
  const params: unknown[] = [];
  if (options.status === 'active') where.push(`o.status not in ('delivered', 'cancelled')`);
  else if (options.status) {
    params.push(options.status);
    where.push(`o.status = $${params.length}`);
  }
  if (options.search) {
    params.push(`%${options.search.replace(/[%_\\]/g, ' ').trim()}%`);
    where.push(`(cast(o.number as text) ilike $${params.length} or o.title ilike $${params.length} or u.name ilike $${params.length} or u.email ilike $${params.length})`);
  }
  const { rows } = await db.query(
    `${SELECT_ORDER}
       left join threads t on t.order_id = o.id
      ${where.length ? 'where ' + where.join(' and ') : ''}
      order by array_position(array['submitted', 'designing', 'awaiting_approval', 'queued', 'printing', 'quality_check', 'shipped', 'delivered', 'cancelled'], o.status),
               coalesce(t.maker_unread, 0) desc, o.created_at desc
      limit 200`,
    params,
  );
  return rows.map((row) => Object.assign(mapOrder(row), { unread: Number(row.maker_unread) || 0 }));
}

/** How many orders sit in each status, for the top of the maker's dashboard. */
export async function orderCounts(): Promise<Record<OrderStatus, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ status: OrderStatus; count: number }>('select status, count(*)::int as count from orders group by status');
  const counts = Object.fromEntries(Object.keys(STATUS_LABEL).map((s) => [s, 0])) as Record<OrderStatus, number>;
  for (const row of rows) if (row.status in counts) counts[row.status] = Number(row.count) || 0;
  return counts;
}

/** The story of the order. Buyers do not see the maker's own notes. */
export async function listEvents(orderId: string, viewer: 'buyer' | 'maker'): Promise<OrderEvent[]> {
  const db = await getDb();
  const { rows } = await db.query(`select * from order_events where order_id = $1 ${viewer === 'buyer' ? 'and internal = false' : ''} order by created_at, id`, [orderId]);
  return rows.map((row) => ({
    id: String(row.id),
    status: (row.status as OrderStatus | null) ?? null,
    title: String(row.title),
    body: (row.body as string | null) ?? null,
    byUserId: (row.by_user_id as string | null) ?? null,
    internal: row.internal === true,
    createdAt: String(row.created_at),
  }));
}

/** The price that counts right now: the maker's, else the estimate. */
export function currentPrice(order: Order): { itemsCents: number; shippingCents: number; totalCents: number; isEstimate: boolean; validUntil: string | null } {
  const final = order.breakdown.final;
  if (final) return { itemsCents: final.itemsCents, shippingCents: final.shippingCents, totalCents: final.totalCents, isEstimate: false, validUntil: final.validUntil };
  return { itemsCents: order.subtotalCents, shippingCents: order.shippingCents, totalCents: order.totalCents, isEstimate: true, validUntil: order.breakdown.estimate?.validUntil ?? null };
}

/** Money already returned for this order. */
export function refundedCents(order: Order): number {
  return (order.refund?.entries ?? []).reduce((sum, entry) => sum + entry.amountCents, 0);
}

// --- Writing: what every change shares ----------------------------------------------

async function addEvent(sql: Sql, orderId: string, event: { status?: OrderStatus | null; title: string; body?: string | null; byUserId?: string | null; internal?: boolean }): Promise<void> {
  await sql.query('insert into order_events (id, order_id, status, title, body, by_user_id, internal) values ($1, $2, $3, $4, $5, $6, $7)', [
    newId(),
    orderId,
    event.status ?? null,
    event.title,
    event.body ?? null,
    event.byUserId ?? null,
    event.internal === true,
  ]);
}

/** Puts a line in the order's timeline and the same thing in its chat. */
async function record(orderId: string, event: Parameters<typeof addEvent>[2], noteInChat = true): Promise<void> {
  const db = await getDb();
  await db.tx((tx) => addEvent(tx, orderId, event));
  if (noteInChat) await systemNote(orderId, [event.title, event.body].filter(Boolean).join('. '));
}

/**
 * Moves an order to its next status and tells the buyer. Throws when that
 * step is not allowed, so the caller can pass the reason on.
 */
async function move(order: Order, to: OrderStatus, options: { byUserId?: string | null; title?: string; body?: string | null; tell?: boolean } = {}): Promise<Order> {
  if (!NEXT[order.status].includes(to)) throw new Error(`An order cannot go from ${STATUS_LABEL[order.status]} to ${STATUS_LABEL[to]}.`);
  if (to === 'queued' && order.paymentStatus !== 'paid') throw new Error('An order cannot join the print queue before it is paid for.');
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query('update orders set status = $2, updated_at = now() where id = $1', [order.id, to]);
    await addEvent(tx, order.id, { status: to, title: options.title ?? STATUS_LABEL[to], body: options.body ?? null, byUserId: options.byUserId ?? null });
  });
  await systemNote(order.id, `${options.title ?? STATUS_LABEL[to]}. ${STATUS_NOTE[to]}`);
  if (options.tell !== false) {
    await notify(order.buyerId, {
      kind: 'order',
      title: `Order #${order.number}: ${STATUS_LABEL[to]}`,
      body: options.body ?? STATUS_NOTE[to],
      link: `/orders/${order.id}`,
      email: statusEmail(order.buyerName, order.number, order.title, STATUS_NOTE[to]),
    });
  }
  return (await orderById(order.id))!;
}

/**
 * News from the printers about an order, with nobody clicking: a print began,
 * the last copy came off the printer, or a stopped print goes back in the
 * queue. Quietly does nothing when the order is not in a state where it applies.
 */
export async function printerMoved(orderId: string, change: 'started' | 'finished' | 'stopped' | 'again'): Promise<void> {
  const order = await orderById(orderId);
  if (!order) return;
  if (change === 'started' && order.status === 'queued') {
    await move(order, 'printing');
  } else if (change === 'finished' && order.status === 'printing') {
    await move(order, 'quality_check', { title: 'Printed', body: 'Your item is off the printer. We are checking the layers, the size and the finish.' });
  } else if (change === 'stopped' && order.status === 'printing') {
    await move(order, 'queued', { title: 'Back in the queue', body: 'That print was stopped before it finished. It will be printed again.' });
  } else if (change === 'again' && order.status === 'quality_check') {
    // Printed once and not good enough: it goes back in the queue and is made again.
    await move(order, 'queued', { title: 'Being made again', body: 'We are printing this one again, to get it right.' });
  }
}

/** A line on the order's timeline that only the maker sees. */
export async function internalNote(orderId: string, title: string, body?: string | null): Promise<void> {
  await record(orderId, { title, body, internal: true }, false);
}

// --- Shop orders ----------------------------------------------------------------------

export interface NewLine {
  productId: unknown;
  quantity: unknown;
  options: unknown;
}

/** Countries the shop ships to. */
export const COUNTRIES: [string, string][] = [
  ['US', 'United States'], ['CA', 'Canada'], ['GB', 'United Kingdom'], ['AU', 'Australia'], ['NZ', 'New Zealand'], ['IE', 'Ireland'],
  ['AT', 'Austria'], ['BE', 'Belgium'], ['BG', 'Bulgaria'], ['HR', 'Croatia'], ['CY', 'Cyprus'], ['CZ', 'Czechia'], ['DK', 'Denmark'], ['EE', 'Estonia'],
  ['FI', 'Finland'], ['FR', 'France'], ['DE', 'Germany'], ['GR', 'Greece'], ['HU', 'Hungary'], ['IS', 'Iceland'], ['IT', 'Italy'], ['LV', 'Latvia'],
  ['LI', 'Liechtenstein'], ['LT', 'Lithuania'], ['LU', 'Luxembourg'], ['MT', 'Malta'], ['NL', 'Netherlands'], ['NO', 'Norway'], ['PL', 'Poland'],
  ['PT', 'Portugal'], ['RO', 'Romania'], ['SK', 'Slovakia'], ['SI', 'Slovenia'], ['ES', 'Spain'], ['SE', 'Sweden'], ['CH', 'Switzerland'],
  ['JP', 'Japan'], ['KR', 'South Korea'], ['SG', 'Singapore'], ['TW', 'Taiwan'], ['IL', 'Israel'], ['AE', 'United Arab Emirates'], ['MX', 'Mexico'], ['BR', 'Brazil'],
];

export function cleanShipTo(input: unknown): Check<ShipTo> {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const value: ShipTo = {
    name: cleanText(r.name, 80),
    line1: cleanText(r.line1, 120),
    line2: cleanText(r.line2, 120),
    city: cleanText(r.city, 80),
    region: cleanText(r.region, 80),
    postalCode: cleanText(r.postalCode, 20).toUpperCase(),
    country: cleanText(r.country, 2).toUpperCase(),
  };
  if (value.name.length < 2) return fail('Enter the name for the parcel.', 'name');
  if (value.line1.length < 4) return fail('Enter the street address.', 'line1');
  if (value.city.length < 2) return fail('Enter the city.', 'city');
  if (value.postalCode.length < 3) return fail('Enter the postal or ZIP code.', 'postalCode');
  if (!COUNTRIES.some(([code]) => code === value.country)) return fail('Choose a country from the list.', 'country');
  return { ok: true, value };
}

/** One product with what the buyer chose, priced by the server. No price from the browser is ever used. */
export function priceLine(product: Product, wanted: unknown, settings: ShopSettings): { options: ProductOptions; resolved: ResolvedProduct; unitCents: number } {
  const options = normalizeOptions(product, (wanted && typeof wanted === 'object' ? wanted : {}) as Record<string, unknown>);
  const materials = productMaterials(product, offeredMaterials(settings).map((m) => m.id));
  if (materials.length > 0 && !materials.includes(options.material)) options.material = materials[0]!;
  const resolved = resolveProduct(product, options);
  const unitCents = product.priceCents ?? priced(settings, { shape: resolved.facts, material: options.material, quantity: 1, custom: false, perOrderFees: false }).perItemCents;
  return { options, resolved, unitCents };
}

/** Adds the order fees and shipping to the price of the items. */
function withFeesAndShipping(settings: ShopSettings, itemsCents: number, custom: boolean): { subtotalCents: number; shippingCents: number; totalCents: number } {
  const subtotalCents = itemsCents + settings.pricing.setupFeeCents + (custom ? settings.pricing.designFeeCents : 0);
  const shippingCents = shippingFor(subtotalCents, settings.pricing);
  return { subtotalCents, shippingCents, totalCents: subtotalCents + shippingCents };
}

function validUntil(settings: ShopSettings): string {
  return new Date(Date.now() + settings.pricing.validDays * 86_400_000).toISOString();
}

/** The lines of a cart as they will be charged, priced on the server. Used to place the order, and before that to show the true total. */
export async function priceCart(
  rawLines: unknown,
  settings: ShopSettings,
): Promise<{ ok: true; items: OrderItem[]; count: number; totals: { subtotalCents: number; shippingCents: number; totalCents: number } } | Failure> {
  const lines = (Array.isArray(rawLines) ? rawLines : []).filter((line) => line && typeof line === 'object') as NewLine[];
  if (lines.length === 0) return fail('The cart is empty.');
  if (lines.length > 40) return fail('That is a lot of different items. Split the order in two.');
  const items: OrderItem[] = [];
  for (const line of lines) {
    const product = isUuid(line.productId) ? await getProductById(line.productId) : null;
    if (!product || !product.active) return fail('One of the items in the cart is no longer sold. Remove it and try again.', 'lines');
    const quantity = clamp(Math.floor(Number(line.quantity) || 1), 1, 20);
    const pricedLine = priceLine(product, line.options, settings);
    items.push({
      productId: product.id,
      name: product.name,
      slug: product.slug,
      category: product.category,
      quantity,
      unitCents: pricedLine.unitCents,
      options: { ...pricedLine.options, size: pricedLine.resolved.size.map((mm) => Math.round(mm * 100) / 100) },
      summary: describeOptions(pricedLine.resolved, pricedLine.options),
    });
  }
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const totals = withFeesAndShipping(settings, items.reduce((sum, item) => sum + item.unitCents * item.quantity, 0), false);
  return { ok: true, items, count, totals };
}

/** An order for things from the shop. Its price is fixed here; the buyer pays at checkout. */
export async function createProductOrder(buyer: User, input: { lines?: unknown; shipTo?: unknown; note?: unknown }): Promise<OrderResult> {
  const ship = cleanShipTo(input.shipTo);
  if (!ship.ok) return ship;
  const cart = await priceCart(input.lines, await getSettings());
  if (!cart.ok) return cart;
  const { items, count, totals } = cart;
  const id = newId();
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query(
      `insert into orders (id, buyer_id, kind, title, items, options, request, status, payment_status, subtotal_cents, shipping_cents, total_cents,
         breakdown, ship_to, note_to_maker, email, created_at, updated_at)
       values ($1, $2, 'product', $3, $4::jsonb, '{}', '{}', 'submitted', 'unpaid', $5, $6, $7, '{}', $8::jsonb, $9, $10, now(), now())`,
      [id, buyer.id, items.length === 1 ? items[0]!.name : `${count} items`, jsonb(items), totals.subtotalCents, totals.shippingCents, totals.totalCents, jsonb(ship.value), cleanText(input.note, 1000) || null, buyer.email],
    );
    await tx.query('insert into threads (id, buyer_id, order_id) values ($1, $2, $3)', [newId(), buyer.id, id]);
    await addEvent(tx, id, { status: 'submitted', title: 'Order placed', body: 'The price is fixed. Pay at checkout to put the order in the print queue.', byUserId: buyer.id });
  });
  return { ok: true, order: (await orderById(id))! };
}

// --- Custom requests -------------------------------------------------------------------

export const HEAT_OPTIONS = [
  { id: 'none', label: 'Room temperature only' },
  { id: 'warm', label: 'Gets warm: near a lamp, in the sun, in a kitchen' },
  { id: 'hot', label: 'Hot: inside a car in summer, near an engine or an oven' },
  { id: 'boiling', label: 'Touching boiling water or steam' },
] as const;

export const LOAD_OPTIONS = [
  { id: 'none', label: 'Nothing pushes or pulls on it' },
  { id: 'light', label: 'Light: its own weight, a lid, a small switch' },
  { id: 'medium', label: 'Medium: a hand pulls it, a door closes on it, a spring pushes' },
  { id: 'heavy', label: 'Heavy or constant: something hangs from it or clamps with force' },
] as const;

/** The sides of a part that make a usable set of photos. */
export const PHOTO_ANGLES = ['In place, showing what it fits into', 'Front', 'Back', 'Left side', 'Right side', 'From above', 'From below', 'Next to the original part'] as const;

/** The least a replacement part is accepted with: several sides of it, so nothing has to be guessed. */
const PART_PHOTOS = 3;

/** Photos the buyer uploaded before there was an order. Only their own pictures count. */
async function ownImages(ids: unknown, buyerId: string): Promise<string[]> {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).filter(isUuid))].slice(0, 12);
  const out: string[] = [];
  for (const id of wanted) {
    const meta = await fileMeta(id);
    if (meta && meta.kind === 'image' && meta.uploaderId === buyerId) out.push(id);
  }
  return out;
}

/** The instant estimate: what the items cost, plus the order fees and shipping. */
export function estimateOf(shape: ShapeFacts, basis: Estimate['basis'], material: MaterialId, quantity: number, settings: ShopSettings): Estimate {
  const pricedOrder: Quote = priced(settings, { shape, material, quantity, custom: true });
  const totals = withFeesAndShipping(settings, pricedOrder.perItemCents * quantity, true);
  return {
    perItemCents: pricedOrder.perItemCents,
    itemsCents: totals.subtotalCents,
    shippingCents: totals.shippingCents,
    totalCents: totals.totalCents,
    grams: pricedOrder.grams,
    hours: pricedOrder.hours,
    basis,
    validUntil: validUntil(settings),
  };
}

/** The draft the buyer started from, measured at the size asked for (brought down if it would not fit the printer); null when they only described the part. */
function draftShape(shape: unknown, params: unknown): ShapeFacts | null {
  const design = cleanDesignInput({ by: 'buyer', shape, params });
  if (!design.shape) return null;
  try {
    const template = getTemplate(design.shape)!;
    const scale = fittingScale(template.size(design.params), scaleOf(design.params));
    return factsOfMesh(buildPart(template, design.params, scale));
  } catch {
    return null;
  }
}

/** A part with no model yet is guessed at about a third solid. */
function sizeShape(size: { length: number; width: number; height: number }): ShapeFacts | null {
  const { length: l, width: w, height: h } = size;
  if (![l, w, h].every((mm) => mm >= 2 && mm <= 600)) return null;
  return { volumeCm3: (l * w * h * 0.3) / 1000, areaCm2: (2 * (l * w + l * h + w * h)) / 100, heightMm: h };
}

export interface CustomEstimate {
  /** The draft the buyer started from, if any. */
  design: { shape: string | null; params: Record<string, number | string> };
  scale: number;
  material: MaterialId;
  color: string;
  quantity: number;
  /** The rough size, when that is what the estimate rests on. */
  size: CustomRequest['size'];
  estimate: Estimate | null;
}

/**
 * What a custom request comes to right now: from its draft model when it has
 * one, else from a rough size, else nothing until the maker prices it.
 */
export function customEstimate(input: Record<string, unknown>, settings: ShopSettings): CustomEstimate {
  const scale = clamp(Number(input.scale) || 1, 0.2, 5);
  // The overall size is kept among the measurements of the draft, so the model is one size everywhere it is used.
  const typed = input.params && typeof input.params === 'object' ? (input.params as Record<string, unknown>) : {};
  const design = cleanDesignInput({ by: 'buyer', shape: input.shape, params: { ...typed, scale } });
  const sizeRaw = (input.size && typeof input.size === 'object' ? input.size : {}) as Record<string, unknown>;
  const size = { length: Number(sizeRaw.length) || 0, width: Number(sizeRaw.width) || 0, height: Number(sizeRaw.height) || 0 };
  const quantity = clamp(Math.floor(Number(input.quantity) || 1), 1, 50);
  const offered = offeredMaterials(settings);
  const material: MaterialId = isMaterialId(input.material) && offered.some((m) => m.id === input.material) ? input.material : 'pla';
  const fromModel = draftShape(input.shape, design.params);
  const shape = fromModel ?? (size.length && size.width && size.height ? sizeShape(size) : null);
  const estimate = shape ? estimateOf(shape, fromModel ? 'model' : 'size', material, quantity, settings) : null;
  return {
    design,
    scale,
    material,
    color: colorById(typeof input.color === 'string' ? input.color : null).id,
    quantity,
    // Only worth remembering the rough size when it is what the estimate rests on.
    size: !fromModel && estimate ? size : null,
    estimate,
  };
}

/**
 * A custom request: what the buyer needs, with photos and measurements, and
 * an estimate to start from. The maker's price comes later, with the design.
 */
export async function createCustomOrder(buyer: User, input: Record<string, unknown>): Promise<OrderResult> {
  const type = input.type === 'part' ? 'part' : 'fun';
  const title = cleanText(input.title, 80);
  const description = cleanText(input.description, 4000);
  const measurements = cleanText(input.measurements, 2000);
  const use = cleanText(input.use, 1000);
  if (title.length < 3) return fail('Give your request a short name, such as "Dishwasher rack clip".', 'title');
  if (description.length < 15) return fail('Describe what you need in a sentence or two.', 'description');

  // What the part is used for comes before anything else is looked at.
  const safetyUses = Array.isArray(input.safetyUses) ? input.safetyUses.filter((s): s is string => typeof s === 'string') : [];
  if (safetyUses.length > 0) return fail('We cannot print a part whose failure could hurt someone. Change what it is used for, or look for a part made for that purpose.', 'safety');
  if (input.safetyConfirmed !== true) return fail('Confirm that the part is not safety-critical.', 'safety');
  const rules = checkRules(title, description, measurements, use);
  if (rules.blocked) return fail(rules.blocked.explanation, 'description');

  const files = await ownImages(input.files, buyer.id);
  const angles = Array.isArray(input.angles) ? input.angles.filter((a): a is string => typeof a === 'string').slice(0, 8) : [];
  const heat = HEAT_OPTIONS.find((option) => option.id === input.heat)?.id ?? '';
  const load = LOAD_OPTIONS.find((option) => option.id === input.load)?.id ?? '';
  if (type === 'part') {
    if (files.length < PART_PHOTOS) return fail(`Send at least ${PART_PHOTOS} photos of the part from different sides.`, 'files');
    if (input.rulerConfirmed !== true) return fail('Put a ruler or tape measure in frame with the part, and confirm it here.', 'ruler');
    if (measurements.length < 10) return fail('Give the real measurements: length, width, height, and any hole or diameter that matters.', 'measurements');
    if (use.length < 5) return fail('Tell us what the part is and what it fits into.', 'use');
    if (!heat || !load) return fail('Tell us about heat and load, so the right material is chosen.', heat ? 'load' : 'heat');
  }

  // The word list is a safety net; these go to the maker to judge.
  const flags = rules.flagged.map((problem) => problem.explanation);
  if (heat === 'boiling') flags.push('Touching boiling water or steam: PLA and PETG will not do.');
  if (load === 'heavy') flags.push('Under a heavy or constant load: check the orientation and the material.');

  const settings = await getSettings();
  const { design, scale, material, color, quantity, size, estimate } = customEstimate(input, settings);
  const totals = estimate ? { subtotalCents: estimate.itemsCents, shippingCents: estimate.shippingCents, totalCents: estimate.totalCents } : { subtotalCents: 0, shippingCents: 0, totalCents: 0 };

  const request: CustomRequest = {
    type,
    title,
    description,
    files,
    angles,
    rulerConfirmed: input.rulerConfirmed === true,
    measurements,
    use,
    heat,
    load,
    safetyUses,
    safetyConfirmed: true,
    shape: design.shape,
    params: design.params,
    scale,
    material,
    color,
    quantity,
    size,
  };
  const id = newId();
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query(
      `insert into orders (id, buyer_id, kind, title, items, options, request, status, payment_status, subtotal_cents, shipping_cents, total_cents,
         breakdown, email, note_to_maker, created_at, updated_at)
       values ($1, $2, 'custom', $3, '[]', '{}', $4::jsonb, 'submitted', 'unpaid', $5, $6, $7, $8::jsonb, $9, $10, now(), now())`,
      [id, buyer.id, title, jsonb(request), totals.subtotalCents, totals.shippingCents, totals.totalCents, jsonb({ estimate, flags }), buyer.email, cleanText(input.note, 1000) || null],
    );
    await tx.query('insert into threads (id, buyer_id, order_id) values ($1, $2, $3)', [newId(), buyer.id, id]);
    if (design.shape) await insertDesign(tx, id, { by: 'buyer', shape: design.shape, params: design.params });
    await addEvent(tx, id, { status: 'submitted', title: 'Request submitted', body: estimate ? 'The estimate is a starting point. Your final price comes with the design.' : 'The maker will price it with the design.', byUserId: buyer.id });
    if (flags.length > 0) await addEvent(tx, id, { title: 'For the maker to check', body: flags.join(' '), internal: true });
    // The request opens the conversation, so the maker has everything in one place.
    const opening = [description, measurements && `Measurements: ${measurements}`, use && `Used for: ${use}`].filter(Boolean).join('\n\n');
    await tx.query('insert into messages (id, thread_id, sender_id, body, from_buyer) values ($1, (select id from threads where order_id = $2), $3, $4, true)', [newId(), id, buyer.id, opening]);
  });
  const order = (await orderById(id))!;
  const link = `/orders/${id}`;
  await notify(buyer.id, {
    kind: 'order',
    title: `Request #${order.number} received`,
    body: 'A maker will look at it and start on the model.',
    link,
    email: requestReceivedEmail(buyer.name, order.number, order.title),
  });
  await notifyMakers(
    {
      kind: 'order',
      title: `New request #${order.number}: ${order.title}`,
      body: flags.length ? `Needs a look: ${flags[0]}` : description.slice(0, 140),
      link: `/admin/orders/${id}`,
      email: makerOrderEmail(order.number, buyer.name, order.title, order.totalCents, true),
    },
    { exceptUserId: buyer.id, push: { title: `New request #${order.number}` } },
  );
  return { ok: true, order };
}

// --- Changes an order goes through ------------------------------------------------------

/** The maker has started on the model. */
export async function startDesigning(orderId: string, byUserId: string): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order) return fail('That order is not there.');
  if (order.status !== 'submitted') return { ok: true, order };
  return { ok: true, order: await move(order, 'designing', { byUserId }) };
}

/**
 * The maker's price and, with it, the design for the buyer to approve. The
 * buyer then approves both, or asks for a change. A different material or
 * colour can come with it (a part that gets hot needs PETG, say); the buyer
 * sees the change with the design.
 */
export async function setQuote(orderId: string, input: { itemsCents: unknown; note?: unknown; design?: DesignInput | null; material?: MaterialId; color?: string }, byUserId: string): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order || order.kind !== 'custom') return fail('Only a custom request is quoted.');
  if (order.paymentStatus !== 'unpaid') return fail('This order is already paid for.');
  const itemsCents = Math.round(Number(input.itemsCents) || 0);
  if (!(itemsCents >= 100 && itemsCents <= 2_000_000)) return fail('Enter a price between $1 and $20,000.', 'itemsCents');
  const note = cleanText(input.note, 2000) || null;
  const settings = await getSettings();
  const shippingCents = shippingFor(itemsCents, settings.pricing);
  const final = { itemsCents, shippingCents, totalCents: itemsCents + shippingCents, validUntil: validUntil(settings) };
  const request = order.request;
  const material = input.material && input.material !== request?.material ? input.material : undefined;
  const color = input.color && input.color !== request?.color ? colorById(input.color).id : undefined;
  let designId: string | undefined;
  const db = await getDb();
  await db.tx(async (tx) => {
    // The buyer is shown the design that came with the price, or the newest one there is.
    if (input.design) designId = (await insertDesign(tx, orderId, { ...input.design, by: 'maker' })).id;
    else {
      const latest = await tx.query<{ id: string }>('select id from designs where order_id = $1 order by version desc limit 1', [orderId]);
      designId = latest.rows[0] ? String(latest.rows[0].id) : undefined;
    }
    if (material || color) {
      await tx.query(`update orders set request = request || $2::jsonb where id = $1`, [orderId, jsonb({ ...(material ? { material } : {}), ...(color ? { color } : {}) })]);
      const change = [material && MATERIALS[material].label, color && colorById(color).label].filter(Boolean).join(', ');
      await addEvent(tx, orderId, { title: 'Material changed by the maker', body: `Now ${change}. The buyer sees this with the design.`, byUserId, internal: false });
    }
    await tx.query(
      `update orders set quote_cents = $2, quote_note = $3, subtotal_cents = $2, shipping_cents = $4, total_cents = $5,
         breakdown = breakdown || $6::jsonb, approved_design_id = null, approved_at = null, updated_at = now() where id = $1`,
      [orderId, itemsCents, note, shippingCents, final.totalCents, jsonb({ final: { ...final, designId } })],
    );
  });
  const current = (await orderById(orderId))!;
  // Saying the price again is not a new step; saying it the first time is.
  const fresh =
    current.status === 'awaiting_approval'
      ? await record(orderId, { title: 'Price updated', body: note ?? undefined, byUserId }).then(() => orderById(orderId))
      : await move(current, 'awaiting_approval', { byUserId, title: 'Design and price ready', body: note ?? undefined, tell: false });
  await notify(order.buyerId, {
    kind: 'order',
    title: `Order #${order.number}: design and price ready`,
    body: `${formatMoney(final.totalCents)} including shipping. Approve to go ahead, or ask for a change.`,
    link: `/orders/${orderId}`,
    email: designReadyEmail(order.buyerName, order.number, final.totalCents, note),
  });
  return { ok: true, order: fresh! };
}

/** The buyer accepts the design and the price. Payment follows. */
export async function approveDesign(orderId: string, designId: string | null, buyerId: string): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order || order.buyerId !== buyerId) return fail('That order is not yours.');
  if (order.kind !== 'custom') return fail('Shop items do not need a design approval.');
  if (order.paymentStatus !== 'unpaid' || order.approvedAt) return fail('You already approved this design.');
  if (order.status !== 'awaiting_approval' || !order.breakdown.final) return fail('There is no design to approve yet.');
  // Only the design the price was given for can be approved, never an older version.
  if (order.breakdown.final.designId && designId !== order.breakdown.final.designId) return fail('That is not the version the price was given for. Reload the page.');
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query('update orders set approved_design_id = $2, approved_at = now(), updated_at = now() where id = $1', [orderId, order.breakdown.final!.designId ?? null]);
    await addEvent(tx, orderId, { title: 'Design and price approved', body: 'Next is payment. The order joins the print queue as soon as it is paid for.', byUserId: buyerId });
  });
  return { ok: true, order: (await orderById(orderId))! };
}

/**
 * Payment has arrived, from Stripe or by hand in a demo. The order joins the
 * print queue. Calling it again for the same payment changes nothing.
 */
export async function markPaid(orderId: string, payment: { paymentIntent?: string | null; checkoutId?: string | null; demo?: boolean }): Promise<Order | null> {
  const order = await orderById(orderId);
  if (!order || order.paymentStatus !== 'unpaid') return order;
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query(
      "update orders set payment_status = 'paid', paid_at = now(), stripe_payment_intent = coalesce($2, stripe_payment_intent), stripe_checkout_id = coalesce($3, stripe_checkout_id), updated_at = now() where id = $1",
      [orderId, payment.paymentIntent ?? null, payment.checkoutId ?? null],
    );
    await addEvent(tx, orderId, { title: payment.demo ? 'Paid (demo)' : 'Payment received', body: `${formatMoney(order.totalCents)}.${payment.demo ? ' No card was charged: this site is running without Stripe.' : ''}` });
  });
  const paid = (await orderById(orderId))!;
  // A payment that lands on a cancelled order goes straight back.
  if (paid.status === 'cancelled') {
    await refundOrder(orderId, { amountCents: paid.totalCents, reason: 'The order was already cancelled when the payment arrived.' }, null);
    return orderById(orderId);
  }
  if (notPrintingYet(paid)) await move(paid, 'queued', { tell: false });
  await notify(order.buyerId, {
    kind: 'order',
    title: `Order #${order.number} is in the print queue`,
    body: STATUS_NOTE.queued,
    link: `/orders/${orderId}`,
    email: orderConfirmedEmail(order.buyerName, order.number, order.title, order.totalCents),
  });
  // The maker is told now, not when the cart was filled: an unpaid order is not work yet.
  if (order.kind === 'product') {
    const count = paid.items.reduce((sum, item) => sum + item.quantity, 0);
    await notifyMakers({
      kind: 'order',
      title: `Order #${order.number} paid: ${order.title}`,
      body: `${formatMoney(order.totalCents)} · ${count} ${count === 1 ? 'item' : 'items'}`,
      link: `/admin/orders/${orderId}`,
      email: makerOrderEmail(order.number, order.buyerName, order.title, order.totalCents, false),
    });
  }
  return orderById(orderId);
}

/** Whether an order can be cancelled outright, and what would come back. */
export function cancelTerms(order: Order): { ok: true; refundCents: number; note: string } | { ok: false; reason: string } {
  if (order.status === 'cancelled') return { ok: false, reason: 'This order is already cancelled.' };
  if (order.paymentStatus === 'unpaid') return { ok: true, refundCents: 0, note: 'Nothing has been charged.' };
  if (notPrintingYet(order)) return { ok: true, refundCents: order.totalCents - refundedCents(order), note: 'Nothing has printed yet, so it is refunded in full.' };
  return { ok: false, reason: 'Printing has started, so it cannot be cancelled from here. Send a message and the maker will sort it out.' };
}

/** Cancels the order and returns whatever was paid for it. The maker may cancel at any point; the buyer only before printing. */
export async function cancelOrder(orderId: string, options: { byUserId: string | null; byMaker: boolean; reason?: unknown }): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order) return fail('That order is not there.');
  if (order.status === 'cancelled') return { ok: true, order };
  const terms = cancelTerms(order);
  if (!options.byMaker && !terms.ok) return fail(terms.reason);
  const reason = cleanText(options.reason, 500) || (options.byMaker ? 'Cancelled by the maker.' : 'Cancelled by the buyer.');
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query("update orders set status = 'cancelled', cancelled_at = now(), cancel_reason = $2, updated_at = now() where id = $1", [orderId, reason]);
    await addEvent(tx, orderId, { status: 'cancelled', title: 'Order cancelled', body: reason, byUserId: options.byUserId });
  });
  // Whatever was paid comes back: a cancelled order is never printed.
  const refundCents = order.paymentStatus === 'unpaid' ? 0 : order.totalCents - refundedCents(order);
  if (refundCents > 0) await refundOrder(orderId, { amountCents: refundCents, reason }, options.byUserId);
  await systemNote(orderId, `Order cancelled. ${reason}`);
  await notify(order.buyerId, {
    kind: 'order',
    title: `Order #${order.number} was cancelled`,
    body: refundCents > 0 ? `${reason} ${formatMoney(refundCents)} is on its way back to your card.` : reason,
    link: `/orders/${orderId}`,
    email: statusEmail(order.buyerName, order.number, order.title, `The order was cancelled. ${reason}`),
  });
  return { ok: true, order: (await orderById(orderId))! };
}

/** Writes down money that came back, and whether the order is now fully returned. */
export async function recordRefund(orderId: string, entry: RefundEntry, byUserId: string | null = null): Promise<Order | null> {
  const order = await orderById(orderId);
  if (!order) return null;
  const entries = [...(order.refund?.entries ?? []), entry];
  const returned = entries.reduce((sum, entry) => sum + entry.amountCents, 0);
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query("update orders set refund = $2::jsonb, payment_status = $3, updated_at = now() where id = $1", [orderId, jsonb({ entries }), returned >= order.totalCents ? 'refunded' : 'partially_refunded']);
    await addEvent(tx, orderId, { title: `Refunded ${formatMoney(entry.amountCents)}`, body: entry.reason, byUserId });
  });
  return orderById(orderId);
}

/** Sends money back to the buyer and records it. */
export async function refundOrder(orderId: string, options: { amountCents: number; reason: string }, byUserId: string | null): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order) return fail('That order is not there.');
  if (order.paymentStatus === 'unpaid') return fail('Nothing was paid for this order.');
  const amountCents = Math.round(options.amountCents);
  const left = order.totalCents - refundedCents(order);
  if (!(amountCents > 0 && amountCents <= left)) return fail(`Enter an amount up to ${formatMoney(left)}.`);
  const refund = await refundPayment(order, amountCents);
  if (!refund.ok) return fail(refund.error);
  const fresh = await recordRefund(orderId, { amountCents, at: new Date().toISOString(), reason: cleanText(options.reason, 500), stripeRefundId: refund.stripeRefundId }, byUserId);
  if (!fresh) return fail('That order is not there.');
  // With everything back there is nothing left to print or send, so the order is closed. A delivered order stays
  // delivered: that is a return, not a cancellation.
  if (fresh.paymentStatus === 'refunded' && !['cancelled', 'delivered'].includes(fresh.status)) return cancelOrder(orderId, { byUserId, byMaker: true, reason: 'Refunded in full.' });
  return { ok: true, order: fresh };
}

/** The parcel is on its way. */
export async function markShipped(orderId: string, input: { carrier?: unknown; number?: unknown; url?: unknown }, byUserId: string): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order) return fail('That order is not there.');
  if (!['queued', 'printing', 'quality_check', 'shipped'].includes(order.status)) return fail(`An order that is ${STATUS_LABEL[order.status].toLowerCase()} cannot be marked shipped.`);
  const number = cleanTrackingNumber(cleanText(input.number, 60));
  const problem = trackingProblem(number);
  if (problem) return fail(problem, 'number');
  const carrier = carrierById(cleanText(input.carrier, 40));
  const url = trackingLink(carrier.id, number, cleanText(input.url, 500) || null);
  const db = await getDb();
  await db.tx(async (tx) => {
    await tx.query('update orders set carrier = $2, tracking_number = $3, tracking_url = $4, shipped_at = coalesce(shipped_at, now()), updated_at = now() where id = $1', [orderId, carrier.id, number, url]);
    if (order.status === 'shipped') await addEvent(tx, orderId, { title: 'Tracking updated', body: `${carrier.label} · ${number}`, byUserId });
  });
  const fresh = (await orderById(orderId))!;
  const story = `Shipped with ${carrier.label}. Tracking number ${number}.`;
  if (order.status !== 'shipped') await move(fresh, 'shipped', { byUserId, title: `Shipped with ${carrier.label}`, body: `Tracking number ${number}.`, tell: false });
  else await systemNote(orderId, story);
  await notify(order.buyerId, {
    kind: 'order',
    title: `Order #${order.number} has shipped`,
    body: `${carrier.label} · ${number}`,
    link: `/orders/${orderId}`,
    email: shippedEmail(order.buyerName, order.number, carrier.label, number, url),
  });
  return { ok: true, order: (await orderById(orderId))! };
}

/** The buyer confirms it arrived, or the maker marks it. */
export async function markDelivered(orderId: string, byUserId: string | null): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order) return fail('That order is not there.');
  if (order.status === 'delivered') return { ok: true, order };
  if (order.status !== 'shipped') return fail('The order has not shipped yet.');
  const db = await getDb();
  await db.query('update orders set delivered_at = now() where id = $1', [orderId]);
  return { ok: true, order: await move(order, 'delivered', { byUserId }) };
}

/** A maker moves an order by hand: a reprint back into the queue, and so on. */
export async function setStatus(orderId: string, to: unknown, byUserId: string, reason?: unknown): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order) return fail('That order is not there.');
  if (typeof to !== 'string' || !(to in STATUS_LABEL)) return fail('Unknown status.');
  const status = to as OrderStatus;
  if (status === 'cancelled') return cancelOrder(orderId, { byUserId, byMaker: true, reason });
  if (order.status === status) return { ok: true, order };
  if (status === 'shipped') return fail('Use "Mark shipped" to add the tracking number.');
  try {
    return { ok: true, order: await move(order, status, { byUserId, body: cleanText(reason, 500) || undefined }) };
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'That change is not allowed.');
  }
}

/** A note from the buyer for the maker, such as "leave it with the neighbour". Shown on the order. */
export async function setNote(orderId: string, note: unknown, byUserId: string): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order || order.buyerId !== byUserId) return fail('That order is not yours.');
  const db = await getDb();
  await db.query('update orders set note_to_maker = $2, updated_at = now() where id = $1', [orderId, cleanText(note, 1000) || null]);
  return { ok: true, order: (await orderById(orderId))! };
}

/** Where a custom order is to be sent, given by the buyer when they are ready to pay. */
export async function setShipTo(orderId: string, input: unknown, buyerId: string): Promise<OrderResult> {
  const order = await orderById(orderId);
  if (!order || order.buyerId !== buyerId) return fail('That order is not yours.');
  if (order.status === 'cancelled') return fail('This order was cancelled.');
  if (order.paymentStatus !== 'unpaid') return fail('The address cannot be changed after payment. Send a message instead.');
  const ship = cleanShipTo(input);
  if (!ship.ok) return ship;
  const db = await getDb();
  await db.query('update orders set ship_to = $2::jsonb, updated_at = now() where id = $1', [orderId, jsonb(ship.value)]);
  return { ok: true, order: (await orderById(orderId))! };
}
