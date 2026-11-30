/**
 * Queues a commission's emails in the transaction of the change they report (milestone 13,
 * ADR 0023): the client hears about their commission, and the owner about new requests,
 * revisions, cancellations, and payments. Sent once the transaction commits. Reminders
 * (milestone 13b) are queued the same way by the reminder sweep.
 */
import type { PoolClient } from 'pg';
import type { CommissionStatus } from '@shared/types/commission.ts';
import type { EmailMessage } from '../../adapters/email.ts';
import { config } from '../../config/env.js';
import * as notificationsService from '../notifications/notifications.service.ts';
import * as usersService from '../users/users.service.ts';
import { commissionEmails, type CommissionEmail } from './commissions.emailRules.ts';
import { clientCommissionEmail, ownerCommissionEmail } from './commissions.emails.ts';
import type { OwnerAlertFacts } from './commissions.emails.ts';

export interface CommissionForEmail {
  id: number;
  clientId: number;
  size: string;
  medium: string;
  subjectCount: number;
  fulfillmentType: string;
  isRush: boolean;
  revisionCount: number;
  revisionLimit: number;
  quotedTotalCents: number | null;
  depositCents: number | null;
  balanceCents: number | null;
  quoteExpiresAt?: Date | null;
}

const siteUrl = () => config.publicUrl ?? '';

/**
 * Queues the emails for `commission` moving from `from` (null: just requested) to `to` by
 * `actor`, in the caller's transaction.
 */
export async function queueCommissionEmails(
  {
    commission,
    from,
    to,
    actor,
    reason = null,
  }: {
    commission: CommissionForEmail;
    from: CommissionStatus | null;
    to: CommissionStatus;
    actor: 'client' | 'admin' | 'system';
    reason?: string | null;
  },
  tx: PoolClient,
): Promise<void> {
  await queue(commission, commissionEmails(from, to, actor), { reason, paid: to }, tx);
}

/**
 * Queues a reminder's emails (milestone 13b): the client is reminded; after the second
 * final-payment reminder, the owner is told too.
 */
export async function queueReminderEmails(
  commission: CommissionForEmail,
  reminder: 'quote_expiring' | 'final_payment_1' | 'final_payment_2',
  tx: PoolClient,
): Promise<void> {
  const emails: CommissionEmail[] =
    reminder === 'quote_expiring'
      ? [{ to: 'client', kind: 'quote_expiring' }]
      : [
          { to: 'client', kind: 'final_payment_reminder' },
          ...(reminder === 'final_payment_2'
            ? [{ to: 'owner', kind: 'final_payment_overdue' } as const]
            : []),
        ];
  await queue(commission, emails, { reason: null, paid: 'awaiting_final_payment' }, tx);
}

async function queue(
  commission: CommissionForEmail,
  emails: CommissionEmail[],
  { reason, paid }: { reason: string | null; paid: CommissionStatus },
  tx: PoolClient,
): Promise<void> {
  if (emails.length === 0) return;
  const client = await usersService.findById(commission.clientId, { client: tx });
  const pageUrl = `${siteUrl()}/commissions/${commission.id}`;

  for (const email of emails) {
    const kind = `commission.${email.kind}`;
    if (email.to === 'client') {
      if (!client) continue; // the account was deleted
      let message: EmailMessage;
      if (email.kind === 'shipped' || email.kind === 'delivered') {
        // The owner's shipping wording, with the tracking when there's a label. Imported
        // when needed: the shipping module imports this one's service.
        const { commissionPackageEmail } = await import('../shipping/shipping.tracking.service.ts');
        message = await commissionPackageEmail(commission, email.kind, client.email, tx);
      } else {
        message = clientCommissionEmail(email.kind, client.email, commission, pageUrl);
      }
      await notificationsService.queueEmail(kind, message, { userId: client.id, client: tx });
    } else {
      const facts: OwnerAlertFacts = {
        commission,
        clientName: client?.displayName ?? 'A deleted account',
        paid: paid === 'deposit_paid' ? 'deposit' : 'final',
        reason,
        adminUrl: `${siteUrl()}/admin/commissions/${commission.id}`,
      };
      for (const admin of await usersService.findAdmins({ client: tx })) {
        await notificationsService.queueEmail(
          kind,
          ownerCommissionEmail(email.kind, admin.email, facts),
          { userId: admin.id, client: tx },
        );
      }
    }
  }
}
