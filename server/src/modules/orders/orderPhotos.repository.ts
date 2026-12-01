/**
 * SQL for customers' photos on customizable order items (milestone 14b). Every function
 * accepts an optional `client` so the service can group calls in a transaction.
 */
import type { Pool, PoolClient } from 'pg';
import type { OrderStatus } from '@shared/types/order.ts';
import { pool } from '../../db/pool.js';

type Db = Pool | PoolClient;
type Row = Record<string, unknown>;

export interface OrderPhotoRecord {
  id: number;
  orderId: number;
  orderItemId: number;
  uploadedByUserId: number;
  storageKey: string;
  originalFilename: string | null;
  contentType: string;
  sizeBytes: number;
  width: number;
  height: number;
  createdAt: Date;
}

const COLUMNS = `p.id, i.order_id, p.order_item_id, p.uploaded_by_user_id, p.storage_key,
  p.original_filename, p.content_type, p.size_bytes, p.width, p.height, p.created_at`;

function toPhoto(row: Row): OrderPhotoRecord {
  return {
    id: Number(row.id),
    orderId: Number(row.order_id),
    orderItemId: Number(row.order_item_id),
    uploadedByUserId: Number(row.uploaded_by_user_id),
    storageKey: row.storage_key as string,
    originalFilename: row.original_filename as string | null,
    contentType: row.content_type as string,
    sizeBytes: Number(row.size_bytes),
    width: Number(row.width),
    height: Number(row.height),
    createdAt: row.created_at as Date,
  };
}

export async function insertPhoto(
  photo: Omit<OrderPhotoRecord, 'id' | 'orderId' | 'createdAt'>,
  client: Db = pool,
): Promise<{ id: number; createdAt: Date }> {
  const { rows } = await client.query(
    `INSERT INTO order_item_photos (order_item_id, uploaded_by_user_id, storage_key,
                                    original_filename, content_type, size_bytes, width, height)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, created_at`,
    [
      photo.orderItemId,
      photo.uploadedByUserId,
      photo.storageKey,
      photo.originalFilename,
      photo.contentType,
      photo.sizeBytes,
      photo.width,
      photo.height,
    ],
  );
  return { id: Number(rows[0].id), createdAt: rows[0].created_at as Date };
}

/** An order's photos, oldest first. */
export async function listForOrder(orderId: number, client: Db = pool) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM order_item_photos p
       JOIN order_items i ON i.id = p.order_item_id
      WHERE i.order_id = $1
      ORDER BY p.id`,
    [orderId],
  );
  return rows.map(toPhoto);
}

export async function countForItem(orderItemId: number, client: Db = pool): Promise<number> {
  const { rows } = await client.query(
    'SELECT count(*)::int AS n FROM order_item_photos WHERE order_item_id = $1',
    [orderItemId],
  );
  return Number(rows[0].n);
}

export async function findById(id: number, client: Db = pool): Promise<OrderPhotoRecord | null> {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM order_item_photos p
       JOIN order_items i ON i.id = p.order_item_id
      WHERE p.id = $1`,
    [id],
  );
  return rows[0] ? toPhoto(rows[0]) : null;
}

export async function deleteByIds(ids: number[], client: Db = pool) {
  if (ids.length === 0) return;
  await client.query('DELETE FROM order_item_photos WHERE id = ANY($1::bigint[])', [ids]);
}

/**
 * Photos of orders that ended (moved to one of `endedStatuses`, and still there) before
 * `cutoff`: the expiry sweep deletes them.
 */
export async function listExpired(
  endedStatuses: readonly OrderStatus[],
  cutoff: Date,
  client: Db = pool,
): Promise<{ id: number; storageKey: string }[]> {
  const { rows } = await client.query(
    `SELECT p.id, p.storage_key FROM order_item_photos p
       JOIN order_items i ON i.id = p.order_item_id
       JOIN orders o ON o.id = i.order_id
      WHERE o.status = ANY($1::text[])
        AND (SELECT max(e.created_at) FROM order_events e
              WHERE e.order_id = o.id AND e.to_status = o.status) <= $2`,
    [endedStatuses, cutoff],
  );
  return rows.map((row) => ({ id: Number(row.id), storageKey: row.storage_key as string }));
}

/**
 * Account deletion: removes every photo on the client's orders, inside the deletion's
 * transaction, and returns their storage keys (removed from storage once it commits).
 */
export async function deleteForClient(clientId: number, client: Db = pool): Promise<string[]> {
  const { rows } = await client.query(
    `DELETE FROM order_item_photos p
      USING order_items i, orders o
      WHERE i.id = p.order_item_id AND o.id = i.order_id AND o.client_id = $1
      RETURNING p.storage_key`,
    [clientId],
  );
  return rows.map((row) => row.storage_key as string);
}
