/**
 * Test or real money (milestone 14c, ADR 0027). The mode helper is replaced here so both
 * modes can be checked against the test database: what new payments and orders are marked
 * with, which webhook events are acted on, and what the reports and tree totals count.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import request from 'supertest';

const mode = vi.hoisted(() => ({ live: false }));
vi.mock('../../../lib/paymentMode.ts', () => ({ isLive: () => mode.live }));

const { createApp } = await import('../../../app.js');
const { pool } = await import('../../../db/pool.js');
const { truncateAllTables } = await import('../../../../tests/setup/database.js');
const factories = await import('../../../../tests/factories/index.js');
const { loggedInAgent, TRUSTED_ORIGIN } = await import('../../../../tests/helpers/auth.js');
const { checkoutCompleted, fakeStripe, postWebhook } =
  await import('../../../../tests/helpers/stripe.ts');
const reportsService = await import('../../reports/reports.service.ts');
const givingService = await import('../../giving/giving.service.ts');
const givingRepository = await import('../../giving/giving.repository.ts');

let stripe: ReturnType<typeof fakeStripe>;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await truncateAllTables();
  mode.live = false;
  stripe = fakeStripe();
  app = createApp({ adapters: { email: null, google: null, payments: stripe.gateway } });
});

/** A client's deposit Checkout for a quoted commission (5,000 cents in tests). */
async function startDeposit() {
  const { agent, user } = await loggedInAgent(app);
  const commission = await factories.createQuotedCommission({ clientId: user.id });
  const res = await agent
    .post(`/api/v1/commissions/${commission.id}/payments/deposit`)
    .set('Origin', TRUSTED_ORIGIN);
  expect(res.status).toBe(201);
  return { commission, sessionId: (res.body.data.url as string).split('/').pop()! };
}

const paymentRow = async (commissionId: number) =>
  (
    await pool.query('SELECT status, livemode FROM payments WHERE commission_id = $1', [
      commissionId,
    ])
  ).rows[0];

describe('marking new payments and orders', () => {
  it('marks them test in test mode', async () => {
    const { commission } = await startDeposit();
    expect(await paymentRow(commission.id)).toMatchObject({ livemode: false });
  });

  it('marks them live in live mode, and acts on live events', async () => {
    mode.live = true;
    const { commission, sessionId } = await startDeposit();
    expect(await paymentRow(commission.id)).toMatchObject({ livemode: true });

    const event = { ...checkoutCompleted({ sessionId, amountCents: 5000 }), livemode: true };
    expect((await postWebhook(app, event)).status).toBe(200);
    expect(await paymentRow(commission.id)).toMatchObject({ status: 'succeeded' });
  });

  it('marks a refund like the payment it returns, and a donation like its source', async () => {
    const payment = await factories.createPayment({ livemode: true });
    const order = await factories.createOrder({ livemode: true });
    const paymentsRepository = await import('../payments.repository.ts');
    const refund = await paymentsRepository.insertRefund({
      commissionId: Number(payment.commission_id),
      refundedPaymentId: Number(payment.id),
      amountCents: 100,
      currency: 'usd',
      paymentIntentId: null,
      stripeRefundId: null,
      status: 'pending',
      reason: 'Changed mind',
      requestedByUserId: null,
    });
    const refundRow = await pool.query('SELECT livemode FROM payments WHERE id = $1', [refund.id]);
    expect(refundRow.rows[0].livemode).toBe(true);

    const charity = await factories.createCharity();
    const fromPayment = await givingRepository.insertTreeDonation({
      paymentId: Number(payment.id),
      commissionId: Number(payment.commission_id),
      charityId: Number(charity.id),
      percentage: 25,
      baseAmountCents: 5000,
      donationAmountCents: 200,
      treeCount: 2,
    });
    const fromOrder = await givingRepository.insertOrderTreeDonation({
      orderId: Number(order.id),
      charityId: Number(charity.id),
      percentage: 25,
      baseAmountCents: 800,
      donationAmountCents: 100,
      treeCount: 1,
    });
    const donations = await pool.query(
      'SELECT livemode FROM donations WHERE id = ANY($1::bigint[])',
      [[fromPayment, fromOrder]],
    );
    expect(donations.rows.map((r) => r.livemode)).toEqual([true, true]);
  });
});

describe('webhook events from the other mode', () => {
  it('ignores a live event in test mode (answered 200, nothing recorded)', async () => {
    const { commission, sessionId } = await startDeposit();
    const event = { ...checkoutCompleted({ sessionId, amountCents: 5000 }), livemode: true };

    const res = await postWebhook(app, event);

    expect(res.status).toBe(200);
    expect(await paymentRow(commission.id)).toMatchObject({ status: 'pending' });
    const seen = await pool.query('SELECT count(*)::int AS n FROM processed_webhook_events');
    expect(seen.rows[0].n).toBe(0);
  });

  it('ignores a test event in live mode', async () => {
    mode.live = true;
    const { commission, sessionId } = await startDeposit();

    const res = await postWebhook(app, checkoutCompleted({ sessionId, amountCents: 5000 }));

    expect(res.status).toBe(200);
    expect(await paymentRow(commission.id)).toMatchObject({ status: 'pending' });
  });
});

describe('what the totals count', () => {
  /** A succeeded payment, a paid order, and a requested donation for each mode. */
  async function bothModes() {
    for (const livemode of [false, true]) {
      const payment = await factories.createPayment({
        livemode,
        amountCents: livemode ? 7000 : 5000,
      });
      const order = await factories.createOrder({
        livemode,
        status: 'paid',
        subtotalCents: livemode ? 900 : 800,
        paidAt: new Date(),
        stripePaymentIntentId: `pi_mode_${livemode}`,
      });
      await factories.createDonation({
        paymentId: payment.id,
        commissionId: payment.commission_id,
        livemode,
        treeCount: livemode ? 3 : 2,
        donationAmountCents: livemode ? 300 : 200,
        status: 'owed',
        requestedAt: new Date(),
      });
      await factories.createOrderDonation({
        orderId: order.id,
        livemode,
        treeCount: 1,
        donationAmountCents: 100,
        status: 'pending',
      });
    }
  }

  const thisMonth = async () => {
    const year = new Date().getFullYear();
    const rows = await reportsService.monthlyReport(year);
    return rows.at(-1)!;
  };

  it('counts only test records in test mode', async () => {
    await bothModes();
    expect(await thisMonth()).toMatchObject({ salesCents: 5000, shopSalesCents: 800 });
    expect(await givingService.getPublicTotals()).toEqual({ trees: 3 });
    expect(await givingRepository.listPendingTreeDonationIds(false)).toHaveLength(1);
    const { meta } = await givingService.listDonations({ page: 1, pageSize: 20 });
    expect(meta.total).toBe(2);
  });

  it('counts only live records in live mode, so test money never shows as income', async () => {
    await bothModes();
    mode.live = true;
    expect(await thisMonth()).toMatchObject({
      salesCents: 7000,
      shopSalesCents: 900,
      treesOrdered: 3,
    });
    expect(await givingService.getPublicTotals()).toEqual({ trees: 4 });
    const pending = await givingRepository.listPendingTreeDonationIds(true);
    const { rows } = await pool.query('SELECT livemode FROM donations WHERE id = $1', [pending[0]]);
    expect(pending).toHaveLength(1);
    expect(rows[0].livemode).toBe(true);
  });
});

describe("the site's test-mode flag (milestone 14e)", () => {
  const flag = async (target = app) =>
    (await request(target).get('/api/v1/shop')).body.data.testPayments;

  it('is on while payments take test cards, so the site can say nothing is charged', async () => {
    expect(await flag()).toBe(true);
  });

  it('is off in live mode', async () => {
    mode.live = true;
    expect(await flag()).toBe(false);
  });

  it('is off while payments are switched off (nobody can pay)', async () => {
    const noPayments = createApp({ adapters: { email: null, google: null, payments: null } });
    expect(await flag(noPayments)).toBe(false);
  });
});
