/**
 * Sends the emails a request's change queued (milestone 13, ADR 0023), once its transaction
 * has committed. Controllers await it so the email goes out with the response (and tests
 * see it); if it can't, the outbox's one-minute timer retries. Never throws.
 */
import type { Request } from 'express';

export async function sendQueuedEmails(req: Request): Promise<void> {
  await req.app.locals.sendEmails?.();
}
