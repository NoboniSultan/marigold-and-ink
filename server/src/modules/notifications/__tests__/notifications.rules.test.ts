import { describe, it, expect } from 'vitest';
import { MAX_ATTEMPTS, RETRY_DELAYS_MS, nextAttemptAt } from '../notifications.rules.ts';

const NOW = new Date('2026-11-28T12:00:00Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

describe('nextAttemptAt', () => {
  it('waits longer after each failure: 1 min, 5 min, 30 min, 2 h, 12 h', () => {
    expect([1, 2, 3, 4, 5].map((n) => nextAttemptAt(n, NOW))).toEqual([
      later(60_000),
      later(5 * 60_000),
      later(30 * 60_000),
      later(2 * 60 * 60_000),
      later(12 * 60 * 60_000),
    ]);
  });

  it('gives up after the sixth attempt', () => {
    expect(MAX_ATTEMPTS).toBe(6);
    expect(nextAttemptAt(6, NOW)).toBeNull();
    expect(nextAttemptAt(7, NOW)).toBeNull();
  });

  it('treats a row never counted as the first failure', () => {
    expect(nextAttemptAt(0, NOW)).toEqual(later(RETRY_DELAYS_MS[0]!));
  });
});
