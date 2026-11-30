/**
 * The reminder sweep (milestone 13b, ADR 0024). Runs at startup and every hour:
 *
 * - a quote within 3 days of expiring: the client is reminded, once;
 * - a quote past its 14 days, with no deposit page still open: the request is closed (the
 *   system cancels it), and the client and the owner are told;
 * - a final payment waiting 7 days, then 14: the client is reminded; after 14 the owner is
 *   told too.
 *
 * Each commission is handled in its own transaction, locked, and checked again, so a
 * payment arriving at the same moment wins. Emails are queued in that transaction (ADR 0023);
 * the caller sends them. Never throws: one failure is logged and the rest carry on.
 */
import { withTransaction } from '../../db/transaction.ts';
import { logger } from '../../lib/logger.js';
import * as commissionsService from '../commissions/commissions.service.js';
import { SYSTEM_ACTOR } from '../commissions/commissions.stateMachine.ts';
import * as paymentsService from '../payments/payments.service.ts';
import {
  QUOTE_REMINDER_DAYS_BEFORE,
  finalPaymentReminder,
  quoteAction,
  FINAL_PAYMENT_REMINDER_DAYS,
  type ReminderKind,
} from './reminders.rules.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ReminderResult {
  expired: number;
  reminded: number;
  failed: number;
}

export async function runReminders({ now = new Date() }: { now?: Date } = {}) {
  const result: ReminderResult = { expired: 0, reminded: 0, failed: 0 };
  try {
    await quotes(now, result);
    await finalPayments(now, result);
  } catch (err) {
    logger.error({ err }, 'reminder sweep failed');
  }
  if (result.expired + result.reminded + result.failed > 0) {
    logger.info(result, 'reminders sent');
  }
  return result;
}

async function quotes(now: Date, result: ReminderResult) {
  const soon = new Date(now.getTime() + QUOTE_REMINDER_DAYS_BEFORE * DAY_MS);
  const candidates = (await commissionsService.listQuotedExpiringBy(soon)).filter(
    (c) => c !== null,
  );
  for (const candidate of candidates) {
    try {
      await withTransaction(async (tx) => {
        const commission = await commissionsService.lockCommission(candidate.id, tx);
        if (commission.status !== 'quoted' || !commission.quoteExpiresAt) return;
        const sent: ReminderKind[] = await commissionsService.listReminderKinds(commission.id, {
          client: tx,
        });
        const action = quoteAction({
          expiresAt: commission.quoteExpiresAt,
          now,
          reminded: sent.includes('quote_expiring'),
          checkoutOpen: await paymentsService.hasOpenDepositPage(commission.id, {
            client: tx,
            now,
          }),
        });
        if (action === 'expire') {
          await commissionsService.applyTransition(
            {
              commissionId: commission.id,
              toStatus: 'canceled',
              actor: SYSTEM_ACTOR,
              reason: 'The quote expired',
            },
            { client: tx },
          );
          result.expired += 1;
        } else if (action === 'remind') {
          if (
            await commissionsService.sendReminder(
              commission,
              ['quote_expiring'],
              'quote_expiring',
              tx,
            )
          ) {
            result.reminded += 1;
          }
        }
      });
    } catch (err) {
      result.failed += 1;
      logger.error({ err, commissionId: candidate.id }, 'quote reminder failed');
    }
  }
}

async function finalPayments(now: Date, result: ReminderResult) {
  const since = new Date(now.getTime() - FINAL_PAYMENT_REMINDER_DAYS[0] * DAY_MS);
  const candidates = (await commissionsService.listAwaitingFinalPaymentSince(since)).filter(
    (c) => c !== null,
  );
  for (const candidate of candidates) {
    try {
      await withTransaction(async (tx) => {
        const commission = await commissionsService.lockCommission(candidate.id, tx);
        if (commission.status !== 'awaiting_final_payment') return;
        const due = finalPaymentReminder({
          since: candidate.awaitingSince,
          now,
          sent: await commissionsService.listReminderKinds(commission.id, { client: tx }),
        });
        if (due && (await commissionsService.sendReminder(commission, due.record, due.send, tx))) {
          result.reminded += 1;
        }
      });
    } catch (err) {
      result.failed += 1;
      logger.error({ err, commissionId: candidate.id }, 'final payment reminder failed');
    }
  }
}
