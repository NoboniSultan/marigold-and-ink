import { describe, it, expect } from 'vitest';
import { finalPaymentReminder, quoteAction, quoteExpiresAt } from '../reminders.rules.ts';

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date('2026-11-01T15:00:00Z');
const day = (n: number) => new Date(T0.getTime() + n * DAY);

describe('quoteExpiresAt', () => {
  it('is 14 days after the quote was sent (the terms of service)', () => {
    expect(quoteExpiresAt(T0)).toEqual(day(14));
  });
});

describe('quoteAction', () => {
  const at = (now: Date, extra: Partial<Parameters<typeof quoteAction>[0]> = {}) =>
    quoteAction({ expiresAt: day(14), now, reminded: false, checkoutOpen: false, ...extra });

  it('does nothing before the last 3 days', () => {
    expect(at(day(10))).toBeNull();
  });

  it('reminds once in the last 3 days', () => {
    expect(at(day(11))).toBe('remind');
    expect(at(day(13.9))).toBe('remind');
    expect(at(day(12), { reminded: true })).toBeNull();
  });

  it('expires the quote once its 14 days are over, but not while a payment page is open', () => {
    expect(at(day(14))).toBe('expire');
    expect(at(day(20), { reminded: true })).toBe('expire');
    expect(at(day(14), { checkoutOpen: true })).toBeNull();
  });
});

describe('finalPaymentReminder', () => {
  const at = (now: Date, sent: Parameters<typeof finalPaymentReminder>[0]['sent'] = []) =>
    finalPaymentReminder({ since: T0, now, sent });

  it('waits a week', () => {
    expect(at(day(6.9))).toBeNull();
  });

  it('reminds after 7 days, then after 14, once each', () => {
    expect(at(day(7))).toEqual({ send: 'final_payment_1', record: ['final_payment_1'] });
    expect(at(day(10), ['final_payment_1'])).toBeNull();
    expect(at(day(14), ['final_payment_1'])).toEqual({
      send: 'final_payment_2',
      record: ['final_payment_2'],
    });
    expect(at(day(30), ['final_payment_1', 'final_payment_2'])).toBeNull();
  });

  it('sends only the second when the first was missed, recording both', () => {
    expect(at(day(15))).toEqual({
      send: 'final_payment_2',
      record: ['final_payment_1', 'final_payment_2'],
    });
  });
});
