/**
 * Commission emails (milestone 13, ADR 0023): each change queues its emails in its own
 * transaction, and the request that made it sends them once it has committed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { pool } from '../../../db/pool.js';
import { withTransaction } from '../../../db/transaction.ts';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import {
  createCommission,
  createPricingRule,
  createQuotedCommission,
  createUser,
} from '../../../../tests/factories/index.js';
import { loggedInAgent, TRUSTED_ORIGIN } from '../../../../tests/helpers/auth.js';
import { fakeEmail } from '../../../../tests/helpers/email.ts';
import { checkoutCompleted, fakeStripe, postWebhook } from '../../../../tests/helpers/stripe.ts';
import { applyTransition } from '../commissions.service.js';

type Agent = ReturnType<typeof request.agent>;

let email: ReturnType<typeof fakeEmail>;
let stripe: ReturnType<typeof fakeStripe>;
let app: ReturnType<typeof createApp>;
let owner: { id: number; email: string };

beforeEach(async () => {
  await truncateAllTables();
  email = fakeEmail();
  stripe = fakeStripe();
  app = createApp({ adapters: { email: email.sender, google: null, payments: stripe.gateway } });
  owner = await createUser({ role: 'admin', email: 'owner@example.com' });
});

const sent = () => email.sent.map((m) => [m.to, m.subject]);
const transition = (agent: Agent, id: number, toStatus: string, reason?: string) =>
  agent
    .post(`/api/v1/commissions/${id}/transitions`)
    .set('Origin', TRUSTED_ORIGIN)
    .send({ toStatus, ...(reason ? { reason } : {}) });

describe('emails to the owner', () => {
  it('announces a new request, with its details and the admin page', async () => {
    await createPricingRule({ size: 'test-size', medium: 'test-medium' });
    const { agent, user } = await loggedInAgent(app, { displayName: 'Ana' });

    const res = await agent.post('/api/v1/commissions').set('Origin', TRUSTED_ORIGIN).send({
      size: 'test-size',
      medium: 'test-medium',
      subjectCount: 2,
      fulfillmentType: 'physical',
      isRush: true,
    });

    const id = res.body.data.id;
    expect(sent()).toEqual([[owner.email, `New commission request #${id}`]]);
    expect(email.sent[0]!.text).toContain(
      `Ana sent request #${id}: test-size, test-medium, 2 subjects, physical, rush.`,
    );
    expect(email.sent[0]!.text).toContain(`/admin/commissions/${id}`);
    expect(user.email).not.toBe(owner.email);
  });

  it('hears about a revision asked for, and a request the client canceled, with their note', async () => {
    const { agent, user } = await loggedInAgent(app, { displayName: 'Ana' });
    const working = await createQuotedCommission({ clientId: user.id, status: 'in_progress' });
    const waiting = await createCommission({ clientId: user.id });

    await transition(agent, working.id, 'revision', 'Brighter colors, please');
    await transition(agent, waiting.id, 'canceled', 'Changed my mind');

    expect(sent()).toEqual([
      [owner.email, `Revision requested: request #${working.id}`],
      [owner.email, `Canceled: request #${waiting.id}`],
    ]);
    expect(email.sent[0]!.text).toContain('(revision 1 of 2)');
    expect(email.sent[0]!.text).toContain('Their note: Brighter colors, please');
    expect(email.sent[1]!.text).toContain('Reason: Changed my mind');
  });
});

describe('emails to the client', () => {
  it('tells them about the quote, with the amounts and their page', async () => {
    const client = await createUser();
    const commission = await createCommission({ clientId: client.id });

    await applyTransition({
      commissionId: commission.id,
      toStatus: 'quoted',
      actor: { type: 'admin', userId: owner.id },
      via: 'quote',
      extraChanges: { quotedTotalCents: 17001, depositCents: 6800, balanceCents: 10201 },
    });
    await app.locals.sendEmails();

    expect(sent()).toEqual([
      [
        client.email,
        'PLACEHOLDER: subject of the "your quote is ready" (pay the deposit to start) email',
      ],
    ]);
    expect(email.sent[0]!.text).toContain('Total: $170.01');
    expect(email.sent[0]!.text).toContain('Deposit to start: $68.00');
    expect(email.sent[0]!.text).toContain(`/commissions/${commission.id}`);
  });

  it('confirms the deposit to the client and tells the owner, from Stripe’s webhook', async () => {
    const { agent, user } = await loggedInAgent(app, { displayName: 'Ana' });
    const commission = await createQuotedCommission({ clientId: user.id });
    const started = await agent
      .post(`/api/v1/commissions/${commission.id}/payments/deposit`)
      .set('Origin', TRUSTED_ORIGIN);
    const sessionId = (started.body.data.url as string).split('/').pop()!;

    await postWebhook(app, checkoutCompleted({ sessionId, amountCents: 5000 }));

    expect(sent()).toEqual([
      [user.email, 'PLACEHOLDER: subject of the "deposit received" email'],
      [owner.email, `Payment received: request #${commission.id}`],
    ]);
    expect(email.sent[0]!.text).toContain('Deposit paid: $50.00');
    expect(email.sent[1]!.text).toContain(
      `Ana paid the deposit for request #${commission.id} ($50.00).`,
    );
  });

  it('says the files are ready when digital work is paid in full', async () => {
    const { agent, user } = await loggedInAgent(app);
    const commission = await createQuotedCommission({
      clientId: user.id,
      status: 'awaiting_final_payment',
      fulfillmentType: 'digital',
    });
    const started = await agent
      .post(`/api/v1/commissions/${commission.id}/payments/final`)
      .set('Origin', TRUSTED_ORIGIN);
    const sessionId = (started.body.data.url as string).split('/').pop()!;

    await postWebhook(app, checkoutCompleted({ sessionId, amountCents: 5000 }));

    expect(sent()).toEqual([
      [
        user.email,
        'PLACEHOLDER: subject of the "paid in full, your files are ready to download" email',
      ],
      [owner.email, `Payment received: request #${commission.id}`],
    ]);
    expect(email.sent[1]!.text).toContain('paid the balance');
  });

  it('uses the owner’s shipping wording when a package is marked shipped by hand', async () => {
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const client = await createUser();
    const commission = await createQuotedCommission({
      clientId: client.id,
      status: 'ready_to_ship',
      fulfillmentType: 'physical',
    });

    const res = await transition(admin, commission.id, 'shipped');

    expect(res.status).toBe(200);
    expect(sent()).toEqual([[client.email, 'Your Marigold & Ink order is on its way!']]);
    expect(email.sent[0]!.text).toContain(`/commissions/${commission.id}`);
  });

  it('tells them when the owner cancels', async () => {
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const client = await createUser();
    const commission = await createCommission({ clientId: client.id });

    await transition(admin, commission.id, 'canceled', 'Fully booked');

    expect(sent()).toEqual([
      [client.email, 'PLACEHOLDER: subject of the "your commission was canceled" email'],
    ]);
  });

  it('never emails an account that was deleted', async () => {
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const client = await createUser();
    const commission = await createCommission({ clientId: client.id });
    await pool.query(
      `UPDATE users SET deleted_at = now(), email = NULL, password_hash = NULL,
                        email_verified_at = NULL WHERE id = $1`,
      [client.id],
    );

    await transition(admin, commission.id, 'canceled');

    expect(sent()).toEqual([]);
  });
});

describe('the outbox and the transaction', () => {
  it('queues nothing when the change rolls back', async () => {
    const client = await createUser();
    const commission = await createCommission({ clientId: client.id });

    await expect(
      withTransaction(async (tx) => {
        await applyTransition(
          {
            commissionId: commission.id,
            toStatus: 'canceled',
            actor: { type: 'admin', userId: owner.id },
          },
          { client: tx },
        );
        throw new Error('something later failed');
      }),
    ).rejects.toThrow('something later failed');

    const { rows } = await pool.query('SELECT count(*)::int AS n FROM email_outbox');
    expect(rows[0].n).toBe(0);
  });

  it('keeps an email that failed to send, and sends it on the next try', async () => {
    const { agent: admin } = await loggedInAgent(app, { role: 'admin' });
    const client = await createUser();
    const commission = await createCommission({ clientId: client.id });
    email.failOnce();

    const res = await transition(admin, commission.id, 'canceled');

    expect(res.status).toBe(200); // the change stands
    expect(sent()).toEqual([]);
    await pool.query("UPDATE email_outbox SET next_attempt_at = now() - interval '1 second'");
    await app.locals.sendEmails();
    expect(sent()).toEqual([[client.email, expect.stringContaining('canceled')]]);
  });
});
