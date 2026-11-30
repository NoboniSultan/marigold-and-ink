import { describe, it, expect } from 'vitest';
import { STATUSES } from '../../commissions/commissions.stateMachine.ts';
import { canReply, shouldEmail, sideOf } from '../messages.rules.ts';

describe('canReply', () => {
  it('is open at every stage except a canceled or refunded request', () => {
    const closed = STATUSES.filter((status) => !canReply(status));
    expect(closed).toEqual(['canceled', 'refunded']);
    expect(canReply('delivered')).toBe(true);
  });
});

describe('sideOf', () => {
  it('is the studio for an admin, the client otherwise', () => {
    expect(sideOf({ role: 'admin' })).toBe('studio');
    expect(sideOf({ role: 'client' })).toBe('client');
  });
});

describe('shouldEmail', () => {
  it('emails only when the other side had nothing unread from this side', () => {
    expect(shouldEmail(0)).toBe(true);
    expect(shouldEmail(1)).toBe(false);
  });
});
