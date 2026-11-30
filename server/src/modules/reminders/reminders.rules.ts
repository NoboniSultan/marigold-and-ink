/**
 * Quote expiry and reminders (milestone 13b, ADR 0024). Pure, so every branch is unit-tested.
 * The owner's values (2026-11-29): a quote is valid for 14 calendar days (the terms of
 * service, section 3B; change both together), the client is reminded 3 days before it
 * expires, and a waiting final payment is reminded after 7 and 14 days.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export const QUOTE_VALID_DAYS = 14;
export const QUOTE_REMINDER_DAYS_BEFORE = 3;
export const FINAL_PAYMENT_REMINDER_DAYS = Object.freeze([7, 14] as const);

export type ReminderKind = 'quote_expiring' | 'final_payment_1' | 'final_payment_2';

const plusDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY_MS);

/** When a quote sent at `sentAt` stops being payable. */
export function quoteExpiresAt(sentAt: Date): Date {
  return plusDays(sentAt, QUOTE_VALID_DAYS);
}

/**
 * What to do about a quoted commission now: close it once its quote has expired (but not
 * while a payment page is still open: that page closes first), or remind the client in the
 * last 3 days, once.
 */
export function quoteAction({
  expiresAt,
  now,
  reminded,
  checkoutOpen,
}: {
  expiresAt: Date;
  now: Date;
  reminded: boolean;
  checkoutOpen: boolean;
}): 'expire' | 'remind' | null {
  if (now >= expiresAt) return checkoutOpen ? null : 'expire';
  if (!reminded && now >= plusDays(expiresAt, -QUOTE_REMINDER_DAYS_BEFORE)) return 'remind';
  return null;
}

/**
 * The final-payment reminder due now, if any, and the reminders to record with it. If the
 * sweep missed the first (the server slept through it), only the second is sent and both
 * are recorded, so the client never gets two at once.
 */
export function finalPaymentReminder({
  since,
  now,
  sent,
}: {
  since: Date;
  now: Date;
  sent: readonly ReminderKind[];
}): { send: 'final_payment_1' | 'final_payment_2'; record: ReminderKind[] } | null {
  const [first, second] = FINAL_PAYMENT_REMINDER_DAYS;
  if (now >= plusDays(since, second) && !sent.includes('final_payment_2')) {
    return {
      send: 'final_payment_2',
      record: sent.includes('final_payment_1')
        ? ['final_payment_2']
        : ['final_payment_1', 'final_payment_2'],
    };
  }
  if (now >= plusDays(since, first) && !sent.includes('final_payment_1')) {
    return { send: 'final_payment_1', record: ['final_payment_1'] };
  }
  return null;
}
