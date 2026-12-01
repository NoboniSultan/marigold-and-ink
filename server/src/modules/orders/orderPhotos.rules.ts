/**
 * Customers' photos for customizable shop items (milestone 14b, ADR 0026): how many, how
 * large, when they can be changed, and when they're deleted. Pure, so every branch is
 * unit-tested. The limits follow the owner's choices (2026-11-30).
 */
import type { OrderStatus } from '@shared/types/order.ts';

/** Photos per item. */
export const PHOTO_LIMIT = 3;
/** The largest upload (the stored copy is re-encoded and much smaller). */
export const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
/** Photos are kept this long after the order ends, like commission reference photos. */
export const PHOTO_KEEP_DAYS = 90;
/** Signed links last this long; the page asks for fresh ones each time it loads. */
export const PHOTO_LINK_SECONDS = 10 * 60;

/** Photos can be added or removed once the order is paid, until it's sent or collected. */
export function photosOpen(status: OrderStatus): boolean {
  return status === 'paid';
}

/** The statuses that end an order with photos (an unpaid order never has any). */
export const ENDED_STATUSES: readonly OrderStatus[] = Object.freeze(['delivered', 'refunded']);

const DAY_MS = 24 * 60 * 60 * 1000;

/** Orders that ended before this moment have their photos deleted. */
export function photoCutoff(now: Date): Date {
  return new Date(now.getTime() - PHOTO_KEEP_DAYS * DAY_MS);
}
