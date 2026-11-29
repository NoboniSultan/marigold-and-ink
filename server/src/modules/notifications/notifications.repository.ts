/**
 * SQL for the email outbox (milestone 13, ADR 0023). Every function accepts an optional
 * `client`, so an email can be queued in the transaction of the change it reports.
 */
import type { Pool, PoolClient } from 'pg';
import type { EmailMessage } from '../../adapters/email.ts';
import { pool } from '../../db/pool.js';

type Db = Pool | PoolClient;

export interface OutboxEmail {
  id: number;
  kind: string;
  message: EmailMessage;
  /** Attempts so far, counting the one this row was claimed for. */
  attempts: number;
}

export async function insert(
  { kind, userId, message }: { kind: string; userId: number | null; message: EmailMessage },
  client: Db = pool,
): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO email_outbox (kind, user_id, recipient, subject, text_body, html_body)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id`,
    [kind, userId, message.to, message.subject, message.text, message.html],
  );
  return Number(rows[0].id);
}

/**
 * Claims up to `limit` due emails for one attempt: counts the attempt and reserves them for
 * `leaseMs` (so another sender skips them, and a crash mid-send makes them due again).
 * Rows another sender holds are skipped, never waited for.
 */
export async function claimDue(limit: number, leaseMs: number, client: Db = pool) {
  const { rows } = await client.query(
    `UPDATE email_outbox
        SET attempts = attempts + 1,
            next_attempt_at = now() + make_interval(secs => $2::double precision / 1000)
      WHERE id IN (
        SELECT id FROM email_outbox
         WHERE status = 'pending' AND next_attempt_at <= now()
         ORDER BY next_attempt_at, id
         LIMIT $1
         FOR UPDATE SKIP LOCKED
      )
      RETURNING id, kind, recipient, subject, text_body, html_body, attempts`,
    [limit, leaseMs],
  );
  return rows
    .map((row): OutboxEmail => ({
      id: Number(row.id),
      kind: row.kind,
      message: {
        to: row.recipient,
        subject: row.subject,
        text: row.text_body,
        html: row.html_body,
      },
      attempts: row.attempts,
    }))
    .sort((a, b) => a.id - b.id);
}

export async function markSent(id: number, client: Db = pool) {
  await client.query(
    `UPDATE email_outbox SET status = 'sent', sent_at = now(), last_error = NULL WHERE id = $1`,
    [id],
  );
}

/** A failed attempt: try again at `retryAt`, or give up (failed) when it's null. */
export async function markFailedAttempt(
  id: number,
  error: string,
  retryAt: Date | null,
  client: Db = pool,
) {
  await client.query(
    `UPDATE email_outbox
        SET last_error = left($2, 500),
            status = CASE WHEN $3::timestamptz IS NULL THEN 'failed' ELSE status END,
            next_attempt_at = coalesce($3::timestamptz, next_attempt_at)
      WHERE id = $1`,
    [id, error, retryAt],
  );
}

/**
 * Deletes emails sent or given up on more than `days` ago (and any still pending after that
 * long, which only happens while email is switched off). Returns how many went.
 */
export async function purgeOlderThan(days: number, client: Db = pool) {
  const { rowCount } = await client.query(
    `DELETE FROM email_outbox
      WHERE coalesce(sent_at, updated_at) < now() - make_interval(days => $1)`,
    [days],
  );
  return rowCount ?? 0;
}

/** Account deletion: the person's emails, sent or not. */
export async function deleteForUser(userId: number, client: Db = pool) {
  const { rowCount } = await client.query('DELETE FROM email_outbox WHERE user_id = $1', [userId]);
  return rowCount ?? 0;
}
