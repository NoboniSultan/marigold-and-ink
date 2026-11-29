/**
 * The email outbox (milestone 13, ADR 0023).
 *
 * - queueEmail: called inside the transaction of the change an email reports, so the email
 *   exists exactly when the change committed. Nothing is sent yet.
 * - sendDueEmails: after a commit (controllers call app.locals.sendEmails) and every minute,
 *   sends what's due. A failure is retried later (notifications.rules.ts), then given up on.
 * - purgeOldEmails: daily, deletes emails sent or given up on 30 days ago.
 *
 * Sign-up and login codes don't come through here: the person is waiting for them.
 */
import type { PoolClient } from 'pg';
import type { EmailMessage, EmailSender } from '../../adapters/email.ts';
import { config } from '../../config/env.js';
import { hasPlaceholder } from '../../lib/emailText.ts';
import { logger } from '../../lib/logger.js';
import * as outboxRepository from './notifications.repository.ts';
import { KEEP_DAYS, SENDING_LEASE_MS, nextAttemptAt } from './notifications.rules.ts';

/** How many emails one claim takes; the sender keeps claiming until nothing is due. */
const BATCH_SIZE = 20;

/**
 * Queues an email in the caller's transaction. In production, an email whose wording is
 * still a PLACEHOLDER is never queued: the owner hasn't written it yet. Returns the row's
 * ID, or null when it was held back.
 */
export async function queueEmail(
  kind: string,
  message: EmailMessage,
  { userId = null, client }: { userId?: number | null; client?: PoolClient } = {},
): Promise<number | null> {
  if (config.nodeEnv === 'production' && hasPlaceholder(message)) {
    logger.warn({ kind }, 'email not sent: its wording is still a placeholder');
    return null;
  }
  return outboxRepository.insert({ kind, userId, message }, client);
}

/**
 * Sends every email that's due. Never throws: a failed email is kept for a retry, and a
 * failure to reach the database is logged. Without an email sender (email switched off),
 * emails stay queued.
 */
export async function sendDueEmails(
  sender: EmailSender | null | undefined,
  { now = () => new Date() }: { now?: () => Date } = {},
): Promise<{ sent: number; retrying: number; failed: number }> {
  const result = { sent: 0, retrying: 0, failed: 0 };
  if (!sender) return result;
  try {
    for (;;) {
      const batch = await outboxRepository.claimDue(BATCH_SIZE, SENDING_LEASE_MS);
      if (batch.length === 0) break;
      for (const email of batch) {
        try {
          await sender.send(email.message);
          await outboxRepository.markSent(email.id);
          result.sent += 1;
        } catch (err) {
          const retryAt = nextAttemptAt(email.attempts, now());
          const reason = err instanceof Error ? err.message : String(err);
          await outboxRepository.markFailedAttempt(email.id, reason, retryAt);
          if (retryAt) {
            result.retrying += 1;
            logger.warn({ err, emailId: email.id, kind: email.kind }, 'email failed; will retry');
          } else {
            result.failed += 1;
            logger.error({ err, emailId: email.id, kind: email.kind }, 'email given up on');
          }
        }
      }
    }
  } catch (err) {
    logger.error({ err }, 'sending emails failed');
  }
  return result;
}

/** Daily: deletes emails sent or given up on more than 30 days ago. Never throws. */
export async function purgeOldEmails(): Promise<number> {
  try {
    const removed = await outboxRepository.purgeOlderThan(KEEP_DAYS);
    if (removed > 0) logger.info({ removed }, 'old emails deleted');
    return removed;
  } catch (err) {
    logger.error({ err }, 'deleting old emails failed');
    return 0;
  }
}

/** Account deletion, in its transaction: the person's emails, sent or not. */
export function deleteEmailsForUser(userId: number, { client }: { client: PoolClient }) {
  return outboxRepository.deleteForUser(userId, client);
}
