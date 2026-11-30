/**
 * The reminder sweep (milestone 13b, ADR 0024): quote reminders and expiry, final-payment
 * reminders, each once, with their emails through the outbox.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { pool } from '../../../db/pool.js';
import { logger } from '../../../lib/logger.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import {
  createCommissionEvent,
  createPayment,
  createQuotedCommission,
  createUser,
} from '../../../../tests/factories/index.js';
import { fakeEmail } from '../../../../tests/helpers/email.ts';
import { sendDueEmails } from '../../notifications/notifications.service.ts';
import { runReminders } from '../reminders.service.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-01T15:00:00Z');
const day = (n: number) => new Date(NOW.getTime() + n * DAY);

let email: ReturnType<typeof fakeEmail>;
let client: { id: number; email: string };
let owner: { id: number; email: string };

beforeEach(async () => {
  await truncateAllTables();
  email = fakeEmail();
  client = await createUser({ displayName: 'Ana' });
  owner = await createUser({ role: 'admin' });
});

async function sent() {
  await sendDueEmails(email.sender);
  return email.sent.map((m) => [m.to, m.subject]);
}

const status = async (id: number) =>
  (await pool.query('SELECT status FROM commissions WHERE id = $1', [id])).rows[0].status;

describe('quotes', () => {
  const quoted = (expiresInDays: number) =>
    createQuotedCommission({ clientId: client.id, quoteExpiresAt: day(expiresInDays) });

  it('reminds the client 3 days before the quote expires, once', async () => {
    const commission = await quoted(2);
    await quoted(5); // not yet

    expect(await runReminders({ now: NOW })).toEqual({ expired: 0, reminded: 1, failed: 0 });
    expect(await sent()).toEqual([[client.email, 'Your Marigold & Ink quote expires soon']]);
    expect(email.sent[0]!.text).toContain('Valid until: December 3, 2026');
    expect(email.sent[0]!.text).toContain('Deposit to start: $50.00');
    expect(email.sent[0]!.text).toContain(`/commissions/${commission.id}`);

    expect(await runReminders({ now: NOW })).toEqual({ expired: 0, reminded: 0, failed: 0 });
  });

  it('closes a request whose quote expired, telling the client and the owner', async () => {
    const commission = await quoted(-1);

    expect(await runReminders({ now: NOW })).toEqual({ expired: 1, reminded: 0, failed: 0 });

    expect(await status(commission.id)).toBe('canceled');
    const { rows } = await pool.query(
      'SELECT actor_type, reason FROM commission_events WHERE commission_id = $1',
      [commission.id],
    );
    expect(rows).toEqual([{ actor_type: 'system', reason: 'The quote expired' }]);
    expect(await sent()).toEqual([
      [client.email, 'Your Marigold & Ink quote has expired'],
      [owner.email, `Quote expired: request #${commission.id}`],
    ]);
  });

  it('waits for an open deposit page to close before closing the request', async () => {
    const commission = await quoted(-1);
    await createPayment({
      commissionId: commission.id,
      status: 'pending',
      stripePaymentIntentId: null,
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_open',
      checkoutExpiresAt: day(0.01),
    });

    expect((await runReminders({ now: NOW })).expired).toBe(0);
    expect(await status(commission.id)).toBe('quoted');

    // Past the page's own time it counts as closed, even without Stripe's webhook.
    expect((await runReminders({ now: day(0.02) })).expired).toBe(1);
  });
});

describe('final payments', () => {
  async function waiting(sinceDays: number) {
    const commission = await createQuotedCommission({
      clientId: client.id,
      status: 'awaiting_final_payment',
    });
    await createCommissionEvent({
      commissionId: commission.id,
      fromStatus: 'in_progress',
      toStatus: 'awaiting_final_payment',
      actorType: 'admin',
      actorUserId: owner.id,
      createdAt: day(-sinceDays),
    });
    return commission;
  }

  it('reminds after 7 days, then after 14 telling the owner too', async () => {
    const commission = await waiting(8);

    expect((await runReminders({ now: NOW })).reminded).toBe(1);
    expect(await sent()).toEqual([[client.email, 'A reminder: your commission is ready']]);
    expect(email.sent[0]!.text).toContain('Balance due: $50.00');
    expect((await runReminders({ now: NOW })).reminded).toBe(0);

    expect((await runReminders({ now: day(7) })).reminded).toBe(1);
    expect((await sent()).slice(1)).toEqual([
      [client.email, 'A reminder: your commission is ready'],
      [owner.email, `Final payment still waiting: request #${commission.id}`],
    ]);
    expect((await runReminders({ now: day(30) })).reminded).toBe(0);
  });

  it('sends just the second reminder if the first was missed', async () => {
    await waiting(20);

    expect((await runReminders({ now: NOW })).reminded).toBe(1);
    expect((await sent()).map(([, subject]) => subject)).toEqual([
      'A reminder: your commission is ready',
      expect.stringContaining('Final payment still waiting'),
    ]);
    const { rows } = await pool.query('SELECT kind FROM commission_reminders ORDER BY kind');
    expect(rows.map((r) => r.kind)).toEqual(['final_payment_1', 'final_payment_2']);
  });

  it('waits a week before the first reminder', async () => {
    await waiting(3);
    expect(await runReminders({ now: NOW })).toEqual({ expired: 0, reminded: 0, failed: 0 });
  });

  it('leaves a commission alone once it has moved on', async () => {
    const commission = await waiting(8);
    await pool.query(`UPDATE commissions SET status = 'delivered' WHERE id = $1`, [commission.id]);
    expect(await runReminders({ now: NOW })).toEqual({ expired: 0, reminded: 0, failed: 0 });
  });
});

describe('failures', () => {
  it('never throws when the database fails', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('database down'));
    expect(await runReminders({ now: NOW })).toEqual({ expired: 0, reminded: 0, failed: 0 });
    expect(error).toHaveBeenCalledWith(expect.anything(), 'reminder sweep failed');
    vi.restoreAllMocks();
  });
});
