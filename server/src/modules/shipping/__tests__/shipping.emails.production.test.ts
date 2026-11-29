/**
 * In production, the shipping emails are queued with the owner's wording, and one whose
 * wording is a placeholder (should it ever be put back) is held back (milestone 13: the
 * outbox checks it). Only `nodeEnv` is changed here: the database stays the test one.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { pool } from '../../../db/pool.js';
import { logger } from '../../../lib/logger.js';
import { truncateAllTables } from '../../../../tests/setup/database.js';
import { createQuotedCommission, createUser } from '../../../../tests/factories/index.js';

const wording = vi.hoisted(() => ({ placeholder: false }));

vi.mock('../../../config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../config/env.js')>();
  return { ...actual, config: { ...actual.config, nodeEnv: 'production' } };
});

// Lets one test put a placeholder back into the "shipped" email.
vi.mock('../shipping.emails.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../shipping.emails.ts')>();
  return {
    ...actual,
    shippedEmail: (...args: Parameters<typeof actual.shippedEmail>) => {
      const message = actual.shippedEmail(...args);
      return wording.placeholder ? { ...message, subject: 'PLACEHOLDER: subject' } : message;
    },
  };
});

const { applyTransition } = await import('../../commissions/commissions.service.js');

beforeEach(async () => {
  await truncateAllTables();
  wording.placeholder = false;
});

/** The owner marks a physical commission shipped; returns the subjects queued. */
async function markShipped() {
  const client = await createUser();
  const admin = await createUser({ role: 'admin' });
  const commission = await createQuotedCommission({
    clientId: client.id,
    status: 'ready_to_ship',
    fulfillmentType: 'physical',
  });
  await applyTransition({
    commissionId: commission.id,
    toStatus: 'shipped',
    actor: { type: 'admin', userId: admin.id },
  });
  const { rows } = await pool.query('SELECT subject FROM email_outbox ORDER BY id');
  return rows.map((r) => r.subject);
}

describe('shipping emails in production', () => {
  it("are queued with the owner's wording", async () => {
    expect(await markShipped()).toEqual(['Your Marigold & Ink order is on its way!']);
  });

  it('are held back if the wording is a placeholder', async () => {
    wording.placeholder = true;
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    expect(await markShipped()).toEqual([]);
    warn.mockRestore();
  });
});
