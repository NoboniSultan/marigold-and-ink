/**
 * SQL for commission messages (milestone 14, ADR 0025). Every function accepts an optional
 * `client` so the service can group calls in a transaction.
 *
 * A message's side comes from its sender: the commission's client, or else the studio. The
 * commissions table is only read here (joined), never written.
 */
import type { Pool, PoolClient } from 'pg';
import { pool } from '../../db/pool.js';

type Db = Pool | PoolClient;
export type Side = 'client' | 'studio';

export interface MessageRecord {
  id: number;
  commissionId: number;
  from: Side;
  body: string;
  createdAt: Date;
  readAt: Date | null;
}

// The sender's side, for a query that joins commissions as c and messages as m.
const FROM = `CASE WHEN m.sender_user_id = c.client_id THEN 'client' ELSE 'studio' END`;

function toMessage(row: Record<string, unknown>): MessageRecord {
  return {
    id: Number(row.id),
    commissionId: Number(row.commission_id),
    from: row.from_side as Side,
    body: row.body as string,
    createdAt: row.created_at as Date,
    readAt: row.read_at as Date | null,
  };
}

/**
 * The newest `limit` messages after `offset` (a null limit: all of them), oldest first, and
 * the thread's total.
 */
export async function listForCommission(
  commissionId: number,
  { limit, offset }: { limit: number | null; offset: number },
  client: Db = pool,
): Promise<{ messages: MessageRecord[]; total: number }> {
  const [{ rows }, { rows: counted }] = await Promise.all([
    client.query(
      `SELECT * FROM (
         SELECT m.id, m.commission_id, ${FROM} AS from_side, m.body, m.created_at, m.read_at
           FROM messages m JOIN commissions c ON c.id = m.commission_id
          WHERE m.commission_id = $1
          ORDER BY m.created_at DESC, m.id DESC
          LIMIT $2 OFFSET $3
       ) newest
       ORDER BY created_at, id`,
      [commissionId, limit, offset],
    ),
    client.query('SELECT count(*)::int AS total FROM messages WHERE commission_id = $1', [
      commissionId,
    ]),
  ]);
  return { messages: rows.map(toMessage), total: counted[0].total };
}

export async function insert(
  {
    commissionId,
    senderUserId,
    body,
  }: { commissionId: number; senderUserId: number; body: string },
  client: Db = pool,
): Promise<MessageRecord> {
  const { rows } = await client.query(
    `WITH m AS (
       INSERT INTO messages (commission_id, sender_user_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, commission_id, sender_user_id, body, created_at, read_at
     )
     SELECT m.id, m.commission_id, ${FROM} AS from_side, m.body, m.created_at, m.read_at
       FROM m JOIN commissions c ON c.id = m.commission_id`,
    [commissionId, senderUserId, body],
  );
  return toMessage(rows[0]);
}

/** How many messages from `from` in the thread are still unread. */
export async function countUnreadFrom(commissionId: number, from: Side, client: Db = pool) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS unread
       FROM messages m JOIN commissions c ON c.id = m.commission_id
      WHERE m.commission_id = $1 AND m.read_at IS NULL AND ${FROM} = $2`,
    [commissionId, from],
  );
  return rows[0].unread as number;
}

/** Marks the thread's unread messages from `from` as read. Returns how many. */
export async function markReadFrom(commissionId: number, from: Side, client: Db = pool) {
  const { rowCount } = await client.query(
    `UPDATE messages m SET read_at = now()
       FROM commissions c
      WHERE c.id = m.commission_id
        AND m.commission_id = $1 AND m.read_at IS NULL AND ${FROM} = $2`,
    [commissionId, from],
  );
  return rowCount ?? 0;
}

/**
 * Unread messages from `from`, per commission: for a client, only on their own commissions
 * (`clientId`); for the studio (`clientId` null), on every commission.
 */
export async function unreadByCommission(
  { from, clientId }: { from: Side; clientId: number | null },
  client: Db = pool,
): Promise<{ commissionId: number; count: number }[]> {
  const { rows } = await client.query(
    `SELECT m.commission_id, count(*)::int AS count
       FROM messages m JOIN commissions c ON c.id = m.commission_id
      WHERE m.read_at IS NULL
        AND ${FROM} = $1
        AND ($2::bigint IS NULL OR c.client_id = $2)
      GROUP BY m.commission_id
      ORDER BY m.commission_id`,
    [from, clientId],
  );
  return rows.map((r) => ({ commissionId: Number(r.commission_id), count: r.count as number }));
}

/** Account deletion: every message on the client's commissions, from either side. */
export async function deleteForClient(clientId: number, client: Db = pool): Promise<number> {
  const { rowCount } = await client.query(
    `DELETE FROM messages m USING commissions c
      WHERE c.id = m.commission_id AND c.client_id = $1`,
    [clientId],
  );
  return rowCount ?? 0;
}
