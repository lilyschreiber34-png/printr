// The saved conversation of each order: the buyer and the maker, in one
// thread that stays with the order, with photos and files attached.

import { fromJson, getDb, type Row } from '@/db';
import { fileMeta, type FileKind } from './files';
import { isUuid, newId } from './ids';
import type { OrderStatus } from './order-flow';
import { cleanText } from './validation';

/** What can be attached to a message. Anything else is kept out of a chat. */
const ATTACHABLE: FileKind[] = ['image', 'model', 'document'];
const MAX_ATTACHMENTS = 8;
const BODY_LIMIT = 4000;

export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface Message {
  id: string;
  threadId: string;
  orderId: string;
  /** Null for a note from the shop itself, such as a status change. */
  senderId: string | null;
  senderName: string | null;
  fromBuyer: boolean;
  body: string;
  files: Attachment[];
  createdAt: string;
}

export interface Thread {
  id: string;
  orderId: string;
  buyerId: string;
  buyerUnread: number;
  makerUnread: number;
  lastMessageAt: string | null;
}

export type PostResult = { ok: true; message: Message } | { ok: false; error: string };

const MESSAGE_SELECT = `select m.id, m.thread_id, t.order_id, m.sender_id, u.name as sender_name, m.from_buyer, m.body, m.created_at,
  coalesce((select json_agg(json_build_object('id', f.id, 'name', f.name, 'mime', f.mime, 'size', f.size) order by a.id)
             from message_attachments a join files f on f.id = a.file_id where a.message_id = m.id), '[]') as files
  from messages m
  join threads t on t.id = m.thread_id
  left join users u on u.id = m.sender_id`;

function mapMessage(row: Row): Message {
  return {
    id: String(row.id),
    threadId: String(row.thread_id),
    orderId: String(row.order_id),
    senderId: (row.sender_id as string | null) ?? null,
    senderName: (row.sender_name as string | null) ?? null,
    fromBuyer: row.from_buyer === true,
    body: String(row.body ?? ''),
    files: fromJson<Attachment[]>(row.files, []),
    createdAt: String(row.created_at),
  };
}

export async function threadByOrder(orderId: string): Promise<Thread | null> {
  const db = await getDb();
  const { rows } = await db.query('select * from threads where order_id = $1', [orderId]);
  const row = rows[0];
  if (!row) return null;
  return {
    id: String(row.id),
    orderId: String(row.order_id),
    buyerId: String(row.buyer_id),
    buyerUnread: Number(row.buyer_unread) || 0,
    makerUnread: Number(row.maker_unread) || 0,
    lastMessageAt: row.last_message_at ? String(row.last_message_at) : null,
  };
}

/** The thread of an order, made if it is not there yet. Several calls at once still give one thread. */
export async function ensureThread(orderId: string, buyerId: string): Promise<string> {
  const existing = await threadByOrder(orderId);
  if (existing) return existing.id;
  const id = newId();
  const db = await getDb();
  await db.query('insert into threads (id, buyer_id, order_id) values ($1, $2, $3) on conflict (order_id) do nothing', [id, buyerId, orderId]);
  return (await threadByOrder(orderId))?.id ?? id;
}

/** The files a message says it carries, after checking they exist and may be attached. Unknown ones are dropped. */
async function attachmentsFor(fileIds: unknown): Promise<Attachment[]> {
  const ids = [...new Set((Array.isArray(fileIds) ? fileIds : []).filter(isUuid))].slice(0, MAX_ATTACHMENTS);
  const out: Attachment[] = [];
  for (const id of ids) {
    const meta = await fileMeta(id);
    if (meta && ATTACHABLE.includes(meta.kind)) out.push({ id: meta.id, name: meta.name, mime: meta.mime, size: meta.size });
  }
  return out;
}

/**
 * Adds a message. The caller has already checked who is allowed in this
 * thread. Files the maker sends become the buyer's to open, and the other
 * side is told there is something new.
 */
export async function postMessage(threadId: string, input: { senderId: string | null; fromBuyer: boolean; body: unknown; fileIds?: unknown }): Promise<PostResult> {
  const body = cleanText(input.body, BODY_LIMIT);
  const files = await attachmentsFor(input.fileIds);
  if (!body && files.length === 0) return { ok: false, error: 'The message is empty.' };
  const db = await getDb();
  const id = newId();
  await db.tx(async (tx) => {
    const locked = await tx.query<{ buyer_id: string; order_id: string }>('select buyer_id, order_id from threads where id = $1 for update', [threadId]);
    const thread = locked.rows[0];
    if (!thread) throw new Error('That conversation is no longer there.');
    await tx.query('insert into messages (id, thread_id, sender_id, body, from_buyer) values ($1, $2, $3, $4, $5)', [id, threadId, input.senderId, body, input.fromBuyer]);
    for (const file of files) {
      await tx.query('insert into message_attachments (id, message_id, file_id) values ($1, $2, $3) on conflict do nothing', [newId(), id, file.id]);
      if (!input.fromBuyer) await tx.query('update files set owner_id = coalesce(owner_id, $2) where id = $1', [file.id, thread.buyer_id]);
    }
    await tx.query(
      // Whoever posts has read the thread; the other side has one more to read.
      `update threads set last_message_at = now(),
         buyer_unread = case when $2 then 0 else buyer_unread + 1 end,
         maker_unread = case when $2 then maker_unread + 1 else 0 end
       where id = $1`,
      [threadId, input.fromBuyer],
    );
  });
  const { rows } = await db.query(`${MESSAGE_SELECT} where m.id = $1`, [id]);
  return rows[0] ? { ok: true, message: mapMessage(rows[0]) } : { ok: false, error: 'The message could not be saved.' };
}

/** A line from the shop in the thread, such as "Status: Printing". Nobody is unread-counted for it. */
export async function systemNote(orderId: string, text: string): Promise<void> {
  const thread = await threadByOrder(orderId);
  if (!thread || !text) return;
  const db = await getDb();
  await db.query("insert into messages (id, thread_id, sender_id, body, from_buyer) values ($1, $2, null, $3, false)", [newId(), thread.id, cleanText(text, 1000)]);
}

/**
 * Newest last. `before` takes the id of the first message already shown and
 * returns what came before it; `after` takes the id of the last one shown and
 * returns only what is newer, which is what an open conversation keeps asking for.
 */
export async function listMessages(threadId: string, options: { before?: string; after?: string; limit?: number } = {}): Promise<Message[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 60));
  const db = await getDb();
  let rows: Row[];
  if (isUuid(options.before)) {
    ({ rows } = await db.query(
      `${MESSAGE_SELECT} where m.thread_id = $1 and m.created_at < (select created_at from messages where id = $2)
       order by m.created_at desc limit ${limit}`,
      [threadId, options.before],
    ));
    rows.reverse();
  } else if (isUuid(options.after)) {
    ({ rows } = await db.query(
      `${MESSAGE_SELECT} where m.thread_id = $1 and m.created_at > (select created_at from messages where id = $2)
       order by m.created_at, m.id limit ${limit}`,
      [threadId, options.after],
    ));
  } else {
    ({ rows } = await db.query(`${MESSAGE_SELECT} where m.thread_id = $1 order by m.created_at desc limit ${limit}`, [threadId]));
    rows.reverse();
  }
  return rows.map(mapMessage);
}

export async function markThreadRead(threadId: string, side: 'buyer' | 'maker'): Promise<void> {
  const db = await getDb();
  await db.query(side === 'buyer' ? 'update threads set buyer_unread = 0 where id = $1' : 'update threads set maker_unread = 0 where id = $1', [threadId]);
}

/** How many messages are waiting on a buyer, by order id. Orders with none are left out. */
export async function unreadForBuyer(buyerId: string): Promise<Record<string, number>> {
  const db = await getDb();
  const { rows } = await db.query<{ order_id: string; unread: number }>('select order_id, buyer_unread as unread from threads where buyer_id = $1 and buyer_unread > 0', [buyerId]);
  return Object.fromEntries(rows.map((row) => [String(row.order_id), Number(row.unread) || 0]));
}

/** Conversations waiting on the maker, busiest first. */
export async function makerInbox(): Promise<Array<Thread & { orderNumber: number; orderTitle: string; buyerName: string; orderStatus: OrderStatus; preview: string }>> {
  const db = await getDb();
  const { rows } = await db.query(
    `select t.*, o.number, o.title, o.status, u.name as buyer_name,
       (select left(m.body, 160) from messages m where m.thread_id = t.id order by m.created_at desc limit 1) as preview
     from threads t
     join orders o on o.id = t.order_id
     join users u on u.id = t.buyer_id
    where t.maker_unread > 0
    order by t.last_message_at desc limit 50`,
  );
  return rows.map((row) => ({
    id: String(row.id),
    orderId: String(row.order_id),
    buyerId: String(row.buyer_id),
    buyerUnread: Number(row.buyer_unread) || 0,
    makerUnread: Number(row.maker_unread) || 0,
    lastMessageAt: row.last_message_at ? String(row.last_message_at) : null,
    orderNumber: Number(row.number),
    orderTitle: String(row.title),
    orderStatus: row.status as OrderStatus,
    buyerName: String(row.buyer_name ?? ''),
    preview: String(row.preview ?? ''),
  }));
}
