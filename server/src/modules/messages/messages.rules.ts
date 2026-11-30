/**
 * Messaging rules (milestone 14, ADR 0025). Pure, so every branch is unit-tested.
 */
import type { CommissionStatus } from '@shared/types/commission.ts';

/** The longest message, in characters (the database checks the same limit). */
export const MESSAGE_MAX_LENGTH = 5000;

/** A canceled or refunded request keeps its thread, read-only. Delivered stays open. */
export const CLOSED_STATUSES: readonly CommissionStatus[] = Object.freeze(['canceled', 'refunded']);

export function canReply(status: CommissionStatus): boolean {
  return !CLOSED_STATUSES.includes(status);
}

/**
 * Which side a user writes for: the studio (an admin) or the client. Only the commission's
 * own client or an admin gets this far (the service checks access first).
 */
export function sideOf(user: { role: 'client' | 'admin' }): 'client' | 'studio' {
  return user.role === 'admin' ? 'studio' : 'client';
}

/**
 * Emails don't pile up: a new message emails the other side only if it had nothing unread
 * from this side in the thread already. Once they read the thread, the next message emails
 * them again.
 */
export function shouldEmail(unreadBefore: number): boolean {
  return unreadBefore === 0;
}
