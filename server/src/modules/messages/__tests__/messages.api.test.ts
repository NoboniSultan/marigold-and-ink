/**
 * A commission's message thread (milestone 14, ADR 0025): the client and the studio write,
 * the other side is emailed once per batch of unread messages, and a closed request is
 * read-only.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../../../app.js';
import { pool } from '../../../db/pool.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import {
  createCommission,
  createMessage,
  createQuotedCommission,
  createUser,
} from '../../../../tests/factories/index.js';
import { loggedInAgent as signIn, TRUSTED_ORIGIN } from '../../../../tests/helpers/auth.js';
import { messageRateLimiter } from '../../../middleware/rateLimit.js';
import { fakeEmail } from '../../../../tests/helpers/email.ts';
import * as usersService from '../../users/users.service.ts';

type Agent = ReturnType<typeof request.agent>;

let email: ReturnType<typeof fakeEmail>;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  await truncateAllTables();
  email = fakeEmail();
  app = createApp({ adapters: { email: email.sender, google: null, payments: null } });
});

/**
 * Signs a new user in. User IDs restart with each test's empty tables, so the in-memory
 * message limit is cleared for this user first: each test starts with a fresh allowance.
 */
async function loggedInAgent(...args: Parameters<typeof signIn>) {
  const result = await signIn(...args);
  await messageRateLimiter.resetKey(`message:${result.user.id}`);
  return result;
}

const url = (id: number) => `/api/v1/commissions/${id}/messages`;
const post = (agent: Agent, id: number, body: unknown) =>
  agent.post(url(id)).set('Origin', TRUSTED_ORIGIN).send({ body });
const read = (agent: Agent, id: number) =>
  agent.post(`${url(id)}/read`).set('Origin', TRUSTED_ORIGIN);
const sent = () => email.sent.map((m) => [m.to, m.subject]);

/** A client with a commission, and the owner, both signed in. */
async function thread(status = 'in_progress') {
  const client = await loggedInAgent(app, { displayName: 'Ana' });
  const owner = await loggedInAgent(app, { role: 'admin', email: 'owner@example.com' });
  const commission = await createQuotedCommission({ clientId: client.user.id, status });
  return { client, owner, commission };
}

describe('writing and reading a thread', () => {
  it('lets the client and the owner write, and shows each side as theirs', async () => {
    const { client, owner, commission } = await thread();

    const first = await post(client.agent, commission.id, '  Could the background be blue?  ');
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      commissionId: commission.id,
      from: 'client',
      mine: true,
      body: 'Could the background be blue?',
      readAt: null,
    });
    await post(owner.agent, commission.id, 'Of course!');

    const asClient = await client.agent.get(url(commission.id));
    expect(asClient.status).toBe(200);
    expect(asClient.body.meta).toEqual({ page: 1, pageSize: 20, total: 2, canReply: true });
    expect(
      asClient.body.data.map((m: { from: string; mine: boolean }) => [m.from, m.mine]),
    ).toEqual([
      ['client', true],
      ['studio', false],
    ]);
    // The owner's reply marked the client's message as read.
    expect(asClient.body.data[0].readAt).not.toBeNull();

    const asOwner = await owner.agent.get(url(commission.id));
    expect(asOwner.body.data.map((m: { mine: boolean }) => m.mine)).toEqual([false, true]);
  });

  it('shows the newest page, oldest first', async () => {
    const { client, commission } = await thread();
    for (let i = 1; i <= 5; i += 1) {
      await createMessage({ commissionId: commission.id, body: `Message ${i}` });
    }
    const res = await client.agent.get(`${url(commission.id)}?pageSize=2`);
    expect(res.body.data.map((m: { body: string }) => m.body)).toEqual(['Message 4', 'Message 5']);
    expect(res.body.meta.total).toBe(5);
  });

  it('keeps a canceled request readable but closed to new messages (409)', async () => {
    const { client, owner, commission } = await thread('canceled');
    await createMessage({ commissionId: commission.id, body: 'Earlier' });

    const list = await client.agent.get(url(commission.id));
    expect(list.body.meta.canReply).toBe(false);
    expect(list.body.data).toHaveLength(1);

    for (const agent of [client.agent, owner.agent]) {
      const res = await post(agent, commission.id, 'Hello?');
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('MESSAGES_CLOSED');
    }
  });

  it('stays open once the commission is delivered', async () => {
    const { client, commission } = await thread('delivered');
    expect((await post(client.agent, commission.id, 'It arrived!')).status).toBe(201);
  });
});

describe('validation and access', () => {
  it('refuses an empty or overlong message (400)', async () => {
    const { client, commission } = await thread();
    for (const body of ['   ', 'x'.repeat(5001), 42, undefined]) {
      const res = await post(client.agent, commission.id, body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await post(client.agent, commission.id, 'x'.repeat(5000))).status).toBe(201);
  });

  it('requires signing in (401)', async () => {
    const { commission } = await thread();
    expect((await request(app).get(url(commission.id))).status).toBe(401);
    expect((await request(app).get('/api/v1/messages/unread')).status).toBe(401);
    const res = await request(app)
      .post(url(commission.id))
      .set('Origin', TRUSTED_ORIGIN)
      .send({ body: 'Hi' });
    expect(res.status).toBe(401);
  });

  it('keeps another client out of the thread (403), and answers 404 for none', async () => {
    const { commission } = await thread();
    await createMessage({ commissionId: commission.id, body: 'Private' });
    const stranger = await loggedInAgent(app);

    expect((await stranger.agent.get(url(commission.id))).status).toBe(403);
    expect((await post(stranger.agent, commission.id, 'Hi')).status).toBe(403);
    expect((await read(stranger.agent, commission.id)).status).toBe(403);
    expect((await stranger.agent.get(url(999999))).status).toBe(404);
  });

  it('limits how fast one account can send (429)', async () => {
    const { client, commission } = await thread();
    const statuses = [];
    for (let i = 0; i < 21; i += 1) {
      statuses.push((await post(client.agent, commission.id, `Message ${i}`)).status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 201)).toBe(true);
    expect(statuses[20]).toBe(429);
  });
});

describe('emails', () => {
  it("emails the owner about a client's message, once until they read the thread", async () => {
    const { client, owner, commission } = await thread();

    await post(client.agent, commission.id, 'First');
    await post(client.agent, commission.id, 'Second');
    expect(sent()).toEqual([['owner@example.com', `New message: request #${commission.id}`]]);
    expect(email.sent[0]!.text).toContain(
      `Ana sent you a message about request #${commission.id}.`,
    );
    expect(email.sent[0]!.text).toContain(`/admin/commissions/${commission.id}`);
    // The message itself stays on the site.
    expect(email.sent[0]!.text).not.toContain('First');

    expect((await read(owner.agent, commission.id)).status).toBe(204);
    await post(client.agent, commission.id, 'Third');
    expect(sent()).toHaveLength(2);
  });

  it("emails the client about the owner's message, in the owner's wording", async () => {
    const { client, owner, commission } = await thread();

    await post(owner.agent, commission.id, 'Your sketch is ready to look at');
    expect(sent()).toEqual([[client.user.email, 'You have a new message about your commission']]);
    expect(email.sent[0]!.text).toContain("I've sent you a message about your commission.");
    expect(email.sent[0]!.text).toContain(`/commissions/${commission.id}`);
    expect(email.sent[0]!.text).not.toContain('sketch');

    await post(owner.agent, commission.id, 'Take your time');
    expect(sent()).toHaveLength(1);
  });
});

describe('unread counts', () => {
  it("counts the other side's unread messages, per commission, until read", async () => {
    const { client, owner, commission } = await thread();
    const second = await createCommission({ clientId: client.user.id });
    const someoneElse = await createCommission();
    await createMessage({ commissionId: commission.id, senderUserId: owner.user.id });
    await createMessage({ commissionId: commission.id, senderUserId: owner.user.id });
    await createMessage({ commissionId: second.id, senderUserId: owner.user.id });
    await createMessage({ commissionId: second.id }); // the client's own
    await createMessage({ commissionId: someoneElse.id }); // another client's

    const unread = async (agent: Agent) => (await agent.get('/api/v1/messages/unread')).body.data;

    expect(await unread(client.agent)).toEqual({
      total: 3,
      byCommission: [
        { commissionId: commission.id, count: 2 },
        { commissionId: second.id, count: 1 },
      ],
    });
    expect(await unread(owner.agent)).toEqual({
      total: 2,
      byCommission: [
        { commissionId: second.id, count: 1 },
        { commissionId: someoneElse.id, count: 1 },
      ],
    });

    await read(client.agent, commission.id);
    expect((await unread(client.agent)).total).toBe(1);
    // Reading doesn't touch the reader's own messages.
    expect((await unread(owner.agent)).total).toBe(2);
  });
});

describe("the client's data download", () => {
  it('includes each thread, both sides', async () => {
    const { client, owner, commission } = await thread();
    await createMessage({ commissionId: commission.id, body: 'Hi' });
    await createMessage({
      commissionId: commission.id,
      senderUserId: owner.user.id,
      body: 'Hello',
    });

    const res = await client.agent.get('/api/v1/users/me/export');
    expect(res.status).toBe(200);
    expect(res.body.data.commissions[0].messages).toEqual([
      { from: 'client', body: 'Hi', createdAt: expect.any(String) },
      { from: 'studio', body: 'Hello', createdAt: expect.any(String) },
    ]);
  });
});

describe('deleting the account', () => {
  it("removes the threads on the client's commissions, both sides", async () => {
    const { client, owner, commission } = await thread('delivered');
    await createMessage({ commissionId: commission.id });
    await createMessage({ commissionId: commission.id, senderUserId: owner.user.id });
    const other = await createMessage({ commissionId: (await createCommission()).id });

    const res = await client.agent
      .delete('/api/v1/users/me')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ password: client.user.password });

    expect(res.status).toBe(204);
    const { rows } = await pool.query('SELECT id FROM messages');
    expect(rows.map((r) => Number(r.id))).toEqual([Number(other.id)]);
  });
});

describe('a deleted client', () => {
  it('lets the owner write on their commission without emailing anyone', async () => {
    const owner = await loggedInAgent(app, { role: 'admin' });
    const gone = await createUser();
    await usersService.anonymize(gone.id);
    const commission = await createQuotedCommission({ clientId: gone.id, status: 'delivered' });

    expect((await post(owner.agent, commission.id, 'Hello')).status).toBe(201);
    expect(sent()).toEqual([]);
  });
});
