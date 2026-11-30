/**
 * Which emails each commission change sends (milestone 13). An independent table, like the
 * state machine's EXPECTED: change the rules and this table together.
 */
import { describe, it, expect } from 'vitest';
import type { CommissionStatus } from '@shared/types/commission.ts';
import { commissionEmails } from '../commissions.emailRules.ts';

type Actor = 'client' | 'admin' | 'system';
const EXPECTED: [CommissionStatus | null, CommissionStatus, Actor, string[]][] = [
  [null, 'inquiry', 'client', ['owner:requested']],
  ['inquiry', 'quoted', 'admin', ['client:quoted']],
  ['quoted', 'deposit_paid', 'system', ['client:deposit_received', 'owner:payment_received']],
  ['deposit_paid', 'in_progress', 'admin', ['client:started']],
  ['in_progress', 'revision', 'client', ['owner:revision_requested']],
  ['revision', 'in_progress', 'admin', []],
  ['in_progress', 'awaiting_final_payment', 'admin', ['client:final_payment_due']],
  ['in_progress', 'awaiting_final_payment', 'client', ['client:final_payment_due']],
  [
    'awaiting_final_payment',
    'ready_to_ship',
    'system',
    ['client:paid_ships_soon', 'owner:payment_received'],
  ],
  [
    'awaiting_final_payment',
    'delivered',
    'system',
    ['client:files_ready', 'owner:payment_received'],
  ],
  ['ready_to_ship', 'shipped', 'system', ['client:shipped']],
  ['ready_to_ship', 'shipped', 'admin', ['client:shipped']],
  ['shipped', 'delivered', 'system', ['client:delivered']],
  ['inquiry', 'canceled', 'client', ['owner:canceled_by_client']],
  ['quoted', 'canceled', 'admin', ['client:canceled']],
  ['quoted', 'canceled', 'system', ['client:quote_expired', 'owner:quote_expired']],
  ['deposit_paid', 'refunded', 'admin', ['client:refunded']],
  ['awaiting_final_payment', 'refunded', 'system', ['client:refunded']],
  ['delivered', 'completed', 'admin', []],
];

describe('commissionEmails', () => {
  it.each(EXPECTED)('%s → %s by %s sends %j', (from, to, actor, expected) => {
    expect(commissionEmails(from, to, actor).map((e) => `${e.to}:${e.kind}`)).toEqual(expected);
  });
});
