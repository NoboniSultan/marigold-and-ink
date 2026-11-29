/**
 * The email outbox (milestone 13, ADR 0023): queued in a transaction, sent when due, retried,
 * given up on, deleted after 30 days, and deleted with an account.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { pool } from '../../../db/pool.js';
import { withTransaction } from '../../../db/transaction.ts';
import { logger } from '../../../lib/logger.js';
import { buildEmail } from '../../../lib/emailText.ts';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import { createUser } from '../../../../tests/factories/index.js';
import { fakeEmail } from '../../../../tests/helpers/email.ts';
import {
  deleteEmailsForUser,
  purgeOldEmails,
  queueEmail,
  sendDueEmails,
} from '../notifications.service.ts';

beforeEach(truncateAllTables);

const message = (to = 'ana@example.com', subject = 'Hello') => buildEmail(to, subject, ['A line.']);

async function rows() {
  const { rows: found } = await pool.query(
    'SELECT kind, recipient, status, attempts, last_error, sent_at FROM email_outbox ORDER BY id',
  );
  return found;
}

describe('queueEmail', () => {
  it('queues in the caller’s transaction: rolled back, nothing is queued', async () => {
    await expect(
      withTransaction(async (client) => {
        await queueEmail('test.hello', message(), { client });
        throw new Error('the change failed');
      }),
    ).rejects.toThrow('the change failed');
    expect(await rows()).toEqual([]);

    await withTransaction((client) => queueEmail('test.hello', message(), { client }));
    expect(await rows()).toMatchObject([{ kind: 'test.hello', status: 'pending', attempts: 0 }]);
  });

  it('queues placeholder wording outside production (held back there: see the production test)', async () => {
    const placeholder = buildEmail('ana@example.com', 'PLACEHOLDER: a subject', ['x']);
    expect(await queueEmail('test.hello', placeholder)).toEqual(expect.any(Number));
    expect(await rows()).toHaveLength(1);
  });
});

describe('sendDueEmails', () => {
  it('sends what is due, once', async () => {
    const email = fakeEmail();
    await queueEmail('test.a', message('a@example.com'));
    await queueEmail('test.b', message('b@example.com'));

    expect(await sendDueEmails(email.sender)).toEqual({ sent: 2, retrying: 0, failed: 0 });
    expect(email.sent.map((m) => m.to)).toEqual(['a@example.com', 'b@example.com']);
    expect(await rows()).toMatchObject([
      { status: 'sent', attempts: 1, sent_at: expect.any(Date) },
      { status: 'sent', attempts: 1 },
    ]);
    expect(await sendDueEmails(email.sender)).toEqual({ sent: 0, retrying: 0, failed: 0 });
  });

  it('keeps emails queued while email is switched off', async () => {
    await queueEmail('test.a', message());
    expect(await sendDueEmails(null)).toEqual({ sent: 0, retrying: 0, failed: 0 });
    expect(await rows()).toMatchObject([{ status: 'pending', attempts: 0 }]);
  });

  it('retries a failure later, and sends it once due', async () => {
    const email = fakeEmail();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    await queueEmail('test.a', message());
    email.failOnce();

    expect(await sendDueEmails(email.sender)).toEqual({ sent: 0, retrying: 1, failed: 0 });
    expect(await rows()).toMatchObject([
      { status: 'pending', attempts: 1, last_error: 'provider down' },
    ]);
    // Not due yet: nothing happens.
    expect(await sendDueEmails(email.sender)).toEqual({ sent: 0, retrying: 0, failed: 0 });

    await pool.query("UPDATE email_outbox SET next_attempt_at = now() - interval '1 second'");
    expect(await sendDueEmails(email.sender)).toEqual({ sent: 1, retrying: 0, failed: 0 });
    expect(await rows()).toMatchObject([{ status: 'sent', attempts: 2, last_error: null }]);
    warn.mockRestore();
  });

  it('gives up after the sixth attempt, and logs it', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    await queueEmail('test.a', message());
    await pool.query('UPDATE email_outbox SET attempts = 5');
    const failing = { send: vi.fn().mockRejectedValue('not an Error') };

    expect(await sendDueEmails(failing)).toEqual({ sent: 0, retrying: 0, failed: 1 });
    expect(await rows()).toMatchObject([
      { status: 'failed', attempts: 6, last_error: 'not an Error' },
    ]);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'test.a' }),
      'email given up on',
    );
    error.mockRestore();
  });

  it('never throws when the database fails', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('database down'));
    expect(await sendDueEmails(fakeEmail().sender)).toEqual({ sent: 0, retrying: 0, failed: 0 });
    expect(error).toHaveBeenCalledWith(expect.anything(), 'sending emails failed');
    vi.restoreAllMocks();
  });

  it('lets two senders share the work without sending anything twice', async () => {
    const email = fakeEmail();
    for (let i = 0; i < 30; i += 1) await queueEmail('test.a', message(`p${i}@example.com`));
    const [a, b] = await Promise.all([sendDueEmails(email.sender), sendDueEmails(email.sender)]);
    expect(a.sent + b.sent).toBe(30);
    expect(new Set(email.sent.map((m) => m.to)).size).toBe(30);
  });
});

describe('deleting emails', () => {
  it('deletes sent and failed emails after 30 days, keeping newer ones', async () => {
    await queueEmail('test.old', message());
    await queueEmail('test.new', message());
    await sendDueEmails(fakeEmail().sender);
    expect(await purgeOldEmails()).toBe(0); // nothing is 30 days old yet
    await pool.query(
      "UPDATE email_outbox SET sent_at = now() - interval '31 days' WHERE kind = 'test.old'",
    );

    expect(await purgeOldEmails()).toBe(1);
    expect((await rows()).map((r) => r.kind)).toEqual(['test.new']);
  });

  it('never throws when the database fails', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    vi.spyOn(pool, 'query').mockRejectedValueOnce(new Error('database down'));
    expect(await purgeOldEmails()).toBe(0);
    expect(error).toHaveBeenCalledWith(expect.anything(), 'deleting old emails failed');
    vi.restoreAllMocks();
  });

  it("deletes a person's emails, sent or not, with their account", async () => {
    const ana = await createUser();
    const ben = await createUser();
    await queueEmail('test.a', message(), { userId: ana.id });
    await queueEmail('test.b', message(), { userId: ana.id });
    await queueEmail('test.c', message(), { userId: ben.id });
    await sendDueEmails(fakeEmail().sender);
    await queueEmail('test.d', message(), { userId: ana.id });

    expect(await withTransaction((client) => deleteEmailsForUser(ana.id, { client }))).toBe(3);
    expect((await rows()).map((r) => r.kind)).toEqual(['test.c']);
  });
});
