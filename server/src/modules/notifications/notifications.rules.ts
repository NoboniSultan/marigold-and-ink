/**
 * The email outbox's retry schedule (milestone 13, ADR 0023). Pure, so every branch is
 * unit-tested.
 */

/** Waits between attempts: after the 1st failure 1 minute, ..., after the 5th 12 hours. */
export const RETRY_DELAYS_MS = Object.freeze([
  60_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  12 * 60 * 60_000,
]);

/** An email is given up on (failed) after this many attempts. */
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;

/**
 * How long a claimed email is reserved while it's being sent. If the server stops mid-send,
 * it becomes due again after this (and may then be sent twice, which is rare and harmless).
 */
export const SENDING_LEASE_MS = 5 * 60_000;

/** Sent and failed emails are deleted after this many days. */
export const KEEP_DAYS = 30;

/**
 * When to try again after attempt number `attempts` (1-based) failed, or null to give up.
 */
export function nextAttemptAt(attempts: number, now: Date): Date | null {
  if (attempts >= MAX_ATTEMPTS) return null;
  const delay = RETRY_DELAYS_MS[Math.max(attempts, 1) - 1]!;
  return new Date(now.getTime() + delay);
}
