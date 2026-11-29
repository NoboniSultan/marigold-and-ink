/**
 * In production, an email whose wording is still a PLACEHOLDER is never queued: the owner
 * hasn't written it yet. Only `nodeEnv` is changed here; the database stays the test one.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { pool } from '../../../db/pool.js';
import { logger } from '../../../lib/logger.js';
import { buildEmail } from '../../../lib/emailText.ts';
import { truncateAllTables } from '../../../../tests/setup/database.js';

vi.mock('../../../config/env.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../config/env.js')>();
  return { ...actual, config: { ...actual.config, nodeEnv: 'production' } };
});

const { queueEmail } = await import('../notifications.service.ts');

beforeEach(truncateAllTables);

describe('queueEmail in production', () => {
  it('holds back placeholder wording, and queues written wording', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const placeholder = buildEmail('ana@example.com', 'PLACEHOLDER: a subject', ['x']);
    const written = buildEmail('ana@example.com', 'Your quote is ready', ['x']);

    expect(await queueEmail('test.hello', placeholder)).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      { kind: 'test.hello' },
      'email not sent: its wording is still a placeholder',
    );
    expect(await queueEmail('test.hello', written)).toEqual(expect.any(Number));
    const { rows } = await pool.query('SELECT subject FROM email_outbox');
    expect(rows).toEqual([{ subject: 'Your quote is ready' }]);
    warn.mockRestore();
  });
});
