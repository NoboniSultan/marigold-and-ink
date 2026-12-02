/**
 * Sales tax through Stripe Tax (milestone 14d, ADR 0028), with fake Stripe and shipping:
 * checkout asks Stripe to add tax, the tax Stripe reports is kept beside each amount,
 * refunds give back their share of it, and the report and pages keep it apart from sales.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { pool } from '../../../db/pool.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import {
  createPackingType,
  createProduct,
  createProductPhoto,
  createQuotedCommission,
  createVariant,
} from '../../../../tests/factories/index.js';
import { loggedInAgent, TRUSTED_ORIGIN } from '../../../../tests/helpers/auth.js';
import { fakeEmail } from '../../../../tests/helpers/email.ts';
import { fakeShipping, TEST_PACKAGING_FEE_CENTS } from '../../../../tests/helpers/shipping.ts';
import {
  checkoutCompleted,
  fakeStripe,
  postWebhook,
  refundEvent,
} from '../../../../tests/helpers/stripe.ts';
import { monthlyReport } from '../../reports/reports.service.ts';
import { deleteStripeCustomers } from '../payments.service.ts';

type AnyAgent = ReturnType<typeof request.agent> | ReturnType<typeof request>;

const SALES_TAX = { digitalTaxCode: 'txcd_10000000', shopTaxCode: 'txcd_99999999' };

let stripe: ReturnType<typeof fakeStripe>;
let shipping: ReturnType<typeof fakeShipping>;
let email: ReturnType<typeof fakeEmail>;
let app: ReturnType<typeof createApp>;

const build = (salesTax: typeof SALES_TAX | null = SALES_TAX) =>
  createApp({
    adapters: {
      email: email.sender,
      google: null,
      payments: stripe.gateway,
      shipping: shipping.setup,
    },
    shopOpen: true,
    salesTax,
  });

beforeEach(async () => {
  await truncateAllTables();
  stripe = fakeStripe();
  shipping = fakeShipping();
  email = fakeEmail();
  app = build();
});

const post = (agent: AnyAgent, url: string, body: object = {}) =>
  agent.post(url).set('Origin', TRUSTED_ORIGIN).send(body);
const sessionIdOf = (res: request.Response) => (res.body.data.url as string).split('/').pop()!;

// --- Commissions (deposit 5,000 cents in tests) ---

async function taxedDeposit({ fulfillmentType = 'physical', taxCents = 444 } = {}) {
  const { agent, user } = await loggedInAgent(app);
  const commission = await createQuotedCommission({ clientId: user.id, fulfillmentType });
  const started = await post(agent, `/api/v1/commissions/${commission.id}/payments/deposit`);
  expect(started.status).toBe(201);
  const sessionId = sessionIdOf(started);
  const paid = await postWebhook(
    app,
    checkoutCompleted({ sessionId, amountCents: 5000 + taxCents, taxCents }),
  );
  expect(paid.status).toBe(200);
  const { rows } = await pool.query('SELECT * FROM payments WHERE commission_id = $1', [
    commission.id,
  ]);
  return { agent, user, commission, deposit: rows[0], sessionId };
}

describe('commission payments with sales tax', () => {
  it('asks Stripe to add tax, coding digital work with its own code', async () => {
    await taxedDeposit({ fulfillmentType: 'digital' });
    await taxedDeposit({ fulfillmentType: 'physical' });

    expect(stripe.calls.checkout.map((c) => c.request.tax)).toEqual([
      { productTaxCode: 'txcd_10000000' },
      { productTaxCode: null }, // Stripe's preset code
    ]);
    // A deposit has no delivery address yet: Stripe's page asks for what it needs.
    expect(stripe.calls.checkout.every((c) => !c.request.customerId)).toBe(true);
  });

  it('keeps the tax beside the amount, and moves the commission on', async () => {
    const { commission, deposit } = await taxedDeposit();

    expect(deposit).toMatchObject({ status: 'succeeded', amount_cents: 5000, tax_cents: 444 });
    const status = await pool.query('SELECT status FROM commissions WHERE id = $1', [
      commission.id,
    ]);
    expect(status.rows[0].status).toBe('deposit_paid');
  });

  it('shows the tax on the payment for the client', async () => {
    const { agent, commission } = await taxedDeposit();
    const res = await agent.get(`/api/v1/commissions/${commission.id}/payments`);
    expect(res.body.data[0]).toMatchObject({ amountCents: 5000, taxCents: 444 });
  });

  it('gives back the tax share with each refund, and the rest with the last', async () => {
    const { commission, deposit } = await taxedDeposit();
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const refund = (body: object) =>
      post(admin, `/api/v1/admin/commissions/${commission.id}/refunds`, {
        paymentId: Number(deposit.id),
        reason: 'Changed plans',
        ...body,
      });

    const first = await refund({ amountCents: 1999 });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({ amountCents: 1999, taxCents: 178 }); // 177.5 up
    const rest = await refund({});
    expect(rest.body.data).toMatchObject({ amountCents: 3001, taxCents: 266 });

    expect(stripe.calls.refunds.map((r) => r.amountCents)).toEqual([1999 + 178, 3001 + 266]);
  });

  it('splits a refund made in the Stripe Dashboard into amount and tax', async () => {
    const { commission, deposit } = await taxedDeposit();

    const res = await postWebhook(
      app,
      refundEvent({
        refundId: 're_dashboard_1',
        paymentIntentId: deposit.stripe_payment_intent_id,
        amountCents: 2722, // half the deposit (2,500) and half the tax (222)
      }),
    );

    expect(res.status).toBe(200);
    const { rows } = await pool.query(
      `SELECT amount_cents, tax_cents FROM payments
        WHERE commission_id = $1 AND type = 'refund'`,
      [commission.id],
    );
    expect(rows).toEqual([{ amount_cents: 2500, tax_cents: 222 }]);
  });

  it('refunds a late payment with its tax', async () => {
    const { agent, user } = await loggedInAgent(app);
    const commission = await createQuotedCommission({ clientId: user.id });
    const sessionId = sessionIdOf(
      await post(agent, `/api/v1/commissions/${commission.id}/payments/deposit`),
    );
    await pool.query(`UPDATE commissions SET status = 'canceled' WHERE id = $1`, [commission.id]);

    await postWebhook(app, checkoutCompleted({ sessionId, amountCents: 5444, taxCents: 444 }));

    expect(stripe.calls.refunds.map((r) => r.amountCents)).toEqual([5444]);
    const { rows } = await pool.query(
      `SELECT amount_cents, tax_cents FROM payments
        WHERE commission_id = $1 AND type = 'refund'`,
      [commission.id],
    );
    expect(rows).toEqual([{ amount_cents: 5000, tax_cents: 444 }]);
  });

  it('asks for no tax while Stripe Tax is off', async () => {
    app = build(null);
    await taxedDeposit({ taxCents: 0 });
    expect(stripe.calls.checkout[0]!.request.tax).toBeNull();
  });
});

// --- Shop orders ---

const ADDRESS = {
  name: 'Ana Client',
  line1: '215 Clayton St',
  line2: null,
  city: 'Albany',
  state: 'NY',
  postalCode: '12207',
};
const GROUND_TOTAL = 758 + TEST_PACKAGING_FEE_CENTS;

async function shippedOrder({ taxCents = 120 } = {}) {
  const type = await createPackingType({
    name: 'Mailer',
    lengthIn: 9,
    widthIn: 6,
    heightIn: 1,
    weightOz: 1,
  });
  const product = await createProduct({ published: true, packingTypeId: type.id });
  const variant = await createVariant({ productId: product.id, priceCents: 500, weightOz: 1 });
  await createProductPhoto({ productId: product.id });
  const client = await loggedInAgent(app);
  const started = await post(client.agent, '/api/v1/orders', {
    items: [{ variantId: Number(variant.id), quantity: 2 }],
    shipping: {
      address: ADDRESS,
      serviceToken: 'usps_ground_advantage',
      expectedCents: GROUND_TOTAL,
    },
  });
  expect(started.status).toBe(201);
  const orderId = started.body.data.orderId as number;
  await postWebhook(
    app,
    checkoutCompleted({
      sessionId: `cs_test_order-checkout-${orderId}`,
      amountCents: 1000 + GROUND_TOTAL + taxCents,
      taxCents,
    }),
  );
  return { client, orderId };
}

describe('shop orders with sales tax', () => {
  it("taxes where the order goes: the client's Stripe customer holds the address", async () => {
    const { client, orderId } = await shippedOrder();

    expect(stripe.calls.customers).toHaveLength(1);
    expect(stripe.calls.customers[0]).toMatchObject({
      customerId: null,
      email: client.user.email,
      // The address as the carrier standardized it (the one the label goes to).
      address: { name: 'Ana Client', city: 'ALBANY', state: 'NY', postalCode: '12207-0001' },
      idempotencyKey: `customer-order-${orderId}`,
    });
    const sent = stripe.calls.orderCheckout[0]!.request;
    expect(sent).toMatchObject({
      customerId: 'cus_test1',
      tax: { productTaxCode: 'txcd_99999999' },
    });
    expect(sent.lines.at(-1)).toMatchObject({ shipping: true });
  });

  it('updates the same customer on the next order', async () => {
    const { client } = await shippedOrder();
    const type = await createPackingType({
      name: 'Box',
      lengthIn: 8,
      widthIn: 8,
      heightIn: 4,
      weightOz: 5,
    });
    const product = await createProduct({ published: true, packingTypeId: type.id });
    const variant = await createVariant({ productId: product.id, priceCents: 500, weightOz: 1 });
    await post(client.agent, '/api/v1/orders', {
      items: [{ variantId: Number(variant.id), quantity: 1 }],
      shipping: {
        address: ADDRESS,
        serviceToken: 'usps_ground_advantage',
        expectedCents: GROUND_TOTAL,
      },
    });

    expect(stripe.calls.customers.map((c) => c.customerId)).toEqual([null, 'cus_test1']);
    const { rows } = await pool.query('SELECT stripe_customer_id, livemode FROM stripe_customers');
    expect(rows).toEqual([{ stripe_customer_id: 'cus_test1', livemode: false }]);
  });

  it('records the tax, shows it on the order and in the email, and totals with it', async () => {
    const { client, orderId } = await shippedOrder();
    await app.locals.sendEmails();

    const order = (await client.agent.get(`/api/v1/orders/${orderId}`)).body.data;
    expect(order).toMatchObject({
      subtotalCents: 1000,
      shippingCents: GROUND_TOTAL,
      taxCents: 120,
      totalCents: 1000 + GROUND_TOTAL + 120,
    });
    const confirmation = email.sent.find((m) => m.to === client.user.email)!;
    expect(confirmation.text).toContain('Sales tax: $1.20');
  });

  it('refunds the order with its tax, and says so to the admin first', async () => {
    const { orderId } = await shippedOrder();
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });

    const before = (await admin.get(`/api/v1/admin/orders/${orderId}`)).body.data;
    expect(before.refundableCents).toBe(1000 + GROUND_TOTAL + 120);

    const res = await post(admin, `/api/v1/admin/orders/${orderId}/refund`, {
      reason: 'Arrived damaged',
      restock: false,
    });
    expect(res.status).toBe(200);
    expect(stripe.calls.refunds.at(-1)!.amountCents).toBe(1000 + GROUND_TOTAL + 120);
    const { rows } = await pool.query('SELECT amount_cents, tax_cents FROM order_refunds');
    expect(rows).toEqual([{ amount_cents: 1000 + GROUND_TOTAL, tax_cents: 120 }]);
    expect(res.body.data.refundedCents).toBe(1000 + GROUND_TOTAL + 120);
  });

  it('splits a Dashboard refund of an order', async () => {
    const { orderId } = await shippedOrder();
    const { rows: orders } = await pool.query(
      'SELECT stripe_payment_intent_id FROM orders WHERE id = $1',
      [orderId],
    );

    await postWebhook(
      app,
      refundEvent({
        refundId: 're_dash_order',
        paymentIntentId: orders[0].stripe_payment_intent_id,
        amountCents: 1000 + GROUND_TOTAL + 120,
      }),
    );

    const { rows } = await pool.query('SELECT amount_cents, tax_cents FROM order_refunds');
    expect(rows).toEqual([{ amount_cents: 1000 + GROUND_TOTAL, tax_cents: 120 }]);
  });

  it("keeps tax out of the report's sales, in its own columns", async () => {
    await taxedDeposit();
    await shippedOrder();
    const year = new Date().getFullYear();
    const thisMonth = (await monthlyReport(year)).at(-1)!;

    expect(thisMonth).toMatchObject({
      salesCents: 5000,
      shopSalesCents: 1000 + GROUND_TOTAL,
      taxCollectedCents: 444 + 120,
      taxRefundedCents: 0,
    });
  });
});

describe('account deletion', () => {
  it("deletes the client's Stripe customer too", async () => {
    const { client } = await shippedOrder();
    await pool.query(
      `UPDATE orders SET status = 'delivered' WHERE client_id = $1`, // nothing in progress
      [client.user.id],
    );

    const res = await client.agent
      .delete('/api/v1/users/me')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ password: client.user.password });

    expect(res.status).toBe(204);
    expect(stripe.calls.deletedCustomers).toEqual(['cus_test1']);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM stripe_customers');
    expect(rows[0].n).toBe(0);
  });
});

describe('deleting Stripe customers after an account deletion', () => {
  it('keeps going when Stripe fails, and does nothing without Stripe', async () => {
    stripe.failNext('deleteCustomer');
    await deleteStripeCustomers(['cus_a', 'cus_b'], stripe.gateway);
    expect(stripe.calls.deletedCustomers).toEqual(['cus_b']);

    await expect(deleteStripeCustomers(['cus_c'], null)).resolves.toBeUndefined();
  });
});

describe('a confirmation without a total', () => {
  it('still records the payment (and logs the difference)', async () => {
    const { agent, user } = await loggedInAgent(app);
    const commission = await createQuotedCommission({ clientId: user.id });
    const sessionId = sessionIdOf(
      await post(agent, `/api/v1/commissions/${commission.id}/payments/deposit`),
    );
    const event = checkoutCompleted({ sessionId, amountCents: 5000 });
    (event.data.object as Record<string, unknown>).amount_total = null;

    expect((await postWebhook(app, event)).status).toBe(200);
    const { rows } = await pool.query('SELECT status FROM payments WHERE commission_id = $1', [
      commission.id,
    ]);
    expect(rows[0].status).toBe('succeeded');
  });
});
