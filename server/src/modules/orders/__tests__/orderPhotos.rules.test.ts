import { describe, it, expect } from 'vitest';
import { ORDER_STATUSES } from '../orders.stateMachine.ts';
import { ENDED_STATUSES, PHOTO_KEEP_DAYS, photoCutoff, photosOpen } from '../orderPhotos.rules.ts';

describe('order photo rules (milestone 14b)', () => {
  it('opens photos only while the order is paid and not yet sent', () => {
    const open = ORDER_STATUSES.filter(photosOpen);
    expect(open).toEqual(['paid']);
  });

  it('ends an order with photos when it is delivered or refunded', () => {
    expect(ENDED_STATUSES).toEqual(['delivered', 'refunded']);
  });

  it(`deletes photos of orders that ended more than ${PHOTO_KEEP_DAYS} days ago`, () => {
    const now = new Date('2026-12-31T12:00:00Z');
    expect(photoCutoff(now).toISOString()).toBe('2026-10-02T12:00:00.000Z');
  });
});
