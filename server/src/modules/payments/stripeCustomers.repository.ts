/**
 * Clients' Stripe customer records (milestone 14d, ADR 0028): one per account and mode
 * (test and live Stripe keep separate customers). They hold the delivery address, so
 * Stripe Tax charges the tax of the place an order goes to.
 */
import type { Pool, PoolClient } from 'pg';
import { pool } from '../../db/pool.js';

type Db = Pool | PoolClient;

export async function find(
  userId: number,
  livemode: boolean,
  client: Db = pool,
): Promise<string | null> {
  const { rows } = await client.query(
    'SELECT stripe_customer_id FROM stripe_customers WHERE user_id = $1 AND livemode = $2',
    [userId, livemode],
  );
  return (rows[0]?.stripe_customer_id as string | undefined) ?? null;
}

export async function save(
  userId: number,
  livemode: boolean,
  stripeCustomerId: string,
  client: Db = pool,
): Promise<void> {
  await client.query(
    `INSERT INTO stripe_customers (user_id, livemode, stripe_customer_id) VALUES ($1, $2, $3)
     ON CONFLICT ON CONSTRAINT stripe_customers_user_mode_key
     DO UPDATE SET stripe_customer_id = EXCLUDED.stripe_customer_id`,
    [userId, livemode, stripeCustomerId],
  );
}

/** Account deletion: removes the client's rows and returns the customers' IDs in this mode. */
export async function takeForUser(
  userId: number,
  livemode: boolean,
  client: Db = pool,
): Promise<string[]> {
  const { rows } = await client.query(
    'DELETE FROM stripe_customers WHERE user_id = $1 RETURNING stripe_customer_id, livemode',
    [userId],
  );
  return rows
    .filter((row) => row.livemode === livemode)
    .map((row) => row.stripe_customer_id as string);
}
