/**
 * A quote is payable for 14 days (milestone 13b): the deposit page refuses an expired quote,
 * and a page opened near the deadline closes with the quote (or after Stripe's 30-minute
 * minimum).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createApp } from '../../../app.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import { createQuotedCommission } from '../../../../tests/factories/index.js';
import { loggedInAgent, TRUSTED_ORIGIN } from '../../../../tests/helpers/auth.js';
import { fakeStripe } from '../../../../tests/helpers/stripe.ts';

const MINUTE = 60_000;
let stripe: ReturnType<typeof fakeStripe>;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await truncateAllTables();
  stripe = fakeStripe();
  app = createApp({ adapters: { email: null, google: null, payments: stripe.gateway } });
});

async function payDeposit(quoteExpiresAt: Date) {
  const { agent, user } = await loggedInAgent(app);
  const commission = await createQuotedCommission({ clientId: user.id, quoteExpiresAt });
  return agent
    .post(`/api/v1/commissions/${commission.id}/payments/deposit`)
    .set('Origin', TRUSTED_ORIGIN);
}

const pageCloses = () => stripe.calls.checkout.at(-1)!.request.expiresAt.getTime();

describe('paying the deposit on a quote', () => {
  it('is refused once the quote has expired (409)', async () => {
    const res = await payDeposit(new Date(Date.now() - MINUTE));

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('QUOTE_EXPIRED');
    expect(stripe.calls.checkout).toHaveLength(0);
  });

  it('gets the usual hour while the quote has longer than that', async () => {
    const before = Date.now();
    await payDeposit(new Date(Date.now() + 5 * 24 * 60 * MINUTE));
    expect(pageCloses()).toBeGreaterThanOrEqual(before + 60 * MINUTE);
  });

  it('closes with a quote that expires within the hour', async () => {
    const expires = new Date(Date.now() + 45 * MINUTE);
    await payDeposit(expires);
    expect(pageCloses()).toBe(expires.getTime());
  });

  it("still gets Stripe's 30 minutes when the quote has less", async () => {
    const before = Date.now();
    await payDeposit(new Date(Date.now() + 10 * MINUTE));
    expect(pageCloses()).toBeGreaterThanOrEqual(before + 30 * MINUTE);
    expect(pageCloses()).toBeLessThan(before + 31 * MINUTE);
  });
});
