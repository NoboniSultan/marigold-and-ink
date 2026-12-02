/**
 * Commission quotes. Since milestone 14c (ADR 0027) the owner writes each quote's price;
 * nothing is computed from the pricing rules.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { pool } from '../../../db/pool.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import { createCommission } from '../../../../tests/factories/index.js';
import { loggedInAgent, TRUSTED_ORIGIN } from '../../../../tests/helpers/auth.js';

const app = createApp();

beforeEach(truncateAllTables);

// DEPOSIT_PERCENT is 40 in the test environment.
const quoteUrl = (id) => `/api/v1/commissions/${id}/quote`;
const write = (agent, id, body = { amountCents: 17_001 }) =>
  agent.post(quoteUrl(id)).set('Origin', TRUSTED_ORIGIN).send(body);
const send = (agent, id) => agent.post(`${quoteUrl(id)}/send`).set('Origin', TRUSTED_ORIGIN);

const inquiry = (overrides = {}) => createCommission(overrides);

describe('POST /commissions/:id/quote (the owner writes the price)', () => {
  it('saves a draft at the price given, with the deposit and balance it implies', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();

    const res = await write(agent, commission.id, {
      amountCents: 17_001,
      description: '  A3 ink portrait, two subjects  ',
    });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'draft',
      computedAmountCents: 17_001,
      adjustedAmountCents: null,
      totalCents: 17_001,
      depositCents: 6_800, // 40% of 17,001 = 6,800.4, rounded half up
      balanceCents: 10_201,
      sentAt: null,
      lineItems: [
        {
          code: 'commission',
          label: 'A3 ink portrait, two subjects',
          quantity: 1,
          unitAmountCents: 17_001,
          amountCents: 17_001,
        },
      ],
    });
  });

  it('labels it "Commission" without a description', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();

    const res = await write(agent, commission.id, { amountCents: 5_000, description: '  ' });

    expect(res.body.data.lineItems[0].label).toBe('Commission');
  });

  it('replaces an earlier draft, keeping it as superseded history', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();

    await write(agent, commission.id, { amountCents: 9_000 });
    const res = await write(agent, commission.id, { amountCents: 9_500 });

    expect(res.body.data.totalCents).toBe(9_500);
    const { rows } = await pool.query(
      'SELECT status FROM quotes WHERE commission_id = $1 ORDER BY id',
      [commission.id],
    );
    expect(rows.map((r) => r.status)).toEqual(['superseded', 'draft']);
  });

  it.each([
    ['no price', {}, 'amountCents'],
    ['a price of $0', { amountCents: 0 }, 'amountCents'],
    ['fractional cents', { amountCents: 150.5 }, 'amountCents'],
    ['an absurd price', { amountCents: 10_000_001 }, 'amountCents'],
    ['a long description', { amountCents: 100, description: 'x'.repeat(201) }, 'description'],
    ['an unknown field', { amountCents: 100, adjustmentNote: 'x' }, ''],
  ])('rejects %s (400)', async (_label, body, field) => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();

    const res = await write(agent, commission.id, body);

    expect(res.status).toBe(400);
    if (field) expect(res.body.error.details.map((d) => d.path)).toContain(field);
  });

  it('returns 409 QUOTE_NOT_ALLOWED once the commission is past inquiry', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    await write(agent, commission.id);
    await send(agent, commission.id);

    const res = await write(agent, commission.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('QUOTE_NOT_ALLOWED');
  });

  it('is admin only (403 for a client, 401 without a session)', async () => {
    const { agent, user } = await loggedInAgent(app);
    const commission = await inquiry({ clientId: user.id });

    expect((await write(agent, commission.id)).status).toBe(403);
    expect((await write(request(app), commission.id)).status).toBe(401);
  });

  it('returns 404 for a missing commission and 400 for a bad id', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });

    expect((await write(agent, 999999)).body.error.code).toBe('COMMISSION_NOT_FOUND');
    expect((await write(agent, 'abc')).status).toBe(400);
  });

  it('no longer takes adjustments (the PATCH route is gone)', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    const res = await agent
      .patch(quoteUrl(commission.id))
      .set('Origin', TRUSTED_ORIGIN)
      .send({ adjustedAmountCents: 1, adjustmentNote: 'x' });
    expect(res.status).toBe(404);
  });
});

describe('POST /commissions/:id/quote/send', () => {
  it('sends the quote: commission becomes quoted with total, deposit and balance, plus an event', async () => {
    const { agent, user: admin } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    const { body: draft } = await write(agent, commission.id);

    const res = await send(agent, commission.id);

    expect(res.status).toBe(200);
    expect(res.body.data.commission).toMatchObject({
      status: 'quoted',
      quotedTotalCents: 17_001,
      depositCents: 6_800,
      balanceCents: 10_201,
    });
    // Payable for 14 days from when it was sent (the terms; milestone 13b).
    const { quoteExpiresAt } = res.body.data.commission;
    expect(new Date(quoteExpiresAt) - new Date(res.body.data.quote.sentAt)).toBe(14 * 86_400_000);
    expect(res.body.data.quote).toMatchObject({
      id: draft.data.id,
      status: 'sent',
      sentAt: expect.any(String),
    });

    const { rows } = await pool.query(
      `SELECT * FROM commission_events WHERE commission_id = $1 AND to_status = 'quoted'`,
      [commission.id],
    );
    expect(rows[0]).toMatchObject({
      from_status: 'inquiry',
      actor_type: 'admin',
      actor_user_id: admin.id,
      reason: 'Quote sent',
      metadata: { quoteId: draft.data.id, totalCents: 17_001, depositPercent: 40 },
    });
  });

  it('sends an older draft at its adjusted price (quotes from before milestone 14c)', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    await pool.query(
      `INSERT INTO quotes (commission_id, computed_amount_cents, adjusted_amount_cents,
                           adjustment_note, line_items, status)
       VALUES ($1, 17001, 12345, 'Simplified background', '[]', 'draft')`,
      [commission.id],
    );

    const res = await send(agent, commission.id);

    expect(res.body.data.commission).toMatchObject({
      quotedTotalCents: 12_345,
      depositCents: 4_938, // 40% of 12,345 = 4,938.0
      balanceCents: 7_407,
    });
  });

  it('returns 404 QUOTE_NOT_FOUND when there is no draft to send', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();

    const res = await send(agent, commission.id);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('QUOTE_NOT_FOUND');
  });

  it('cannot send twice', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    await write(agent, commission.id);
    await send(agent, commission.id);

    const res = await send(agent, commission.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('QUOTE_NOT_EDITABLE');
  });

  it('rolls everything back if the commission was canceled meanwhile', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    await write(agent, commission.id);
    await pool.query(`UPDATE commissions SET status = 'canceled' WHERE id = $1`, [commission.id]);

    const res = await send(agent, commission.id);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('COMMISSION_INVALID_TRANSITION');
    const { rows } = await pool.query(
      'SELECT status, sent_at FROM quotes WHERE commission_id = $1',
      [commission.id],
    );
    expect(rows[0]).toEqual({ status: 'draft', sent_at: null }); // markSent was rolled back
  });

  it('is admin only (403 for a client, 401 without a session)', async () => {
    const { agent, user } = await loggedInAgent(app);
    const commission = await inquiry({ clientId: user.id });

    expect((await send(agent, commission.id)).status).toBe(403);
    expect((await send(request(app), commission.id)).status).toBe(401);
  });

  it('returns 400 for a bad id', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });

    expect((await send(agent, 'abc')).status).toBe(400);
  });
});

describe('GET /commissions/:id/quote', () => {
  it('hides a draft from the client but shows it once sent', async () => {
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const { agent: client, user } = await loggedInAgent(app);
    const commission = await inquiry({ clientId: user.id });
    await write(admin, commission.id);

    const beforeSend = await client.get(quoteUrl(commission.id));
    expect(beforeSend.status).toBe(404);
    expect(beforeSend.body.error.code).toBe('QUOTE_NOT_FOUND');

    await send(admin, commission.id);
    const afterSend = await client.get(quoteUrl(commission.id));
    expect(afterSend.status).toBe(200);
    expect(afterSend.body.data).toMatchObject({ status: 'sent', totalCents: 17_001 });
  });

  it('shows the admin the draft', async () => {
    const { agent } = await loggedInAgent(app, { role: 'admin' });
    const commission = await inquiry();
    await write(agent, commission.id);

    expect((await agent.get(quoteUrl(commission.id))).body.data.status).toBe('draft');
  });

  it("returns 403 for another client's quote and 401 without a session", async () => {
    const { agent } = await loggedInAgent(app);
    const other = await inquiry();

    expect((await agent.get(quoteUrl(other.id))).status).toBe(403);
    expect((await request(app).get(quoteUrl(other.id))).status).toBe(401);
  });

  it('returns 400 for a bad id', async () => {
    const { agent } = await loggedInAgent(app);

    const res = await agent.get(quoteUrl('abc'));

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
