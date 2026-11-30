/**
 * Which emails a commission's status change sends (milestone 13, ADR 0023). Pure, so every
 * branch is unit-tested; commissions.notifications.ts builds and queues them in the change's
 * transaction.
 */
import type { CommissionStatus } from '@shared/types/commission.ts';

export type ClientEmailKind =
  | 'quoted'
  | 'deposit_received'
  | 'started'
  | 'final_payment_due'
  | 'paid_ships_soon'
  | 'files_ready'
  | 'shipped'
  | 'delivered'
  | 'canceled'
  | 'refunded'
  // Milestone 13b: quote expiry and reminders
  | 'quote_expiring'
  | 'quote_expired'
  | 'final_payment_reminder';

export type OwnerEmailKind =
  | 'requested'
  | 'revision_requested'
  | 'canceled_by_client'
  | 'payment_received'
  | 'quote_expired'
  | 'final_payment_overdue';

export type CommissionEmail =
  { to: 'client'; kind: ClientEmailKind } | { to: 'owner'; kind: OwnerEmailKind };

const client = (kind: ClientEmailKind): CommissionEmail => ({ kind, to: 'client' });
const owner = (kind: OwnerEmailKind): CommissionEmail => ({ kind, to: 'owner' });

/**
 * The emails for a change from `from` (null: the request was just made) to `to`, made by
 * `actor`. Nobody is emailed about their own action, except that a client who pays gets
 * the receipt-like confirmation.
 */
export function commissionEmails(
  from: CommissionStatus | null,
  to: CommissionStatus,
  actor: 'client' | 'admin' | 'system',
): CommissionEmail[] {
  if (from === null) return [owner('requested')];
  switch (to) {
    case 'quoted':
      return [client('quoted')];
    case 'deposit_paid':
      return [client('deposit_received'), owner('payment_received')];
    case 'in_progress':
      // Back from a revision is part of the work, not news.
      return from === 'deposit_paid' ? [client('started')] : [];
    case 'revision':
      return [owner('revision_requested')];
    case 'awaiting_final_payment':
      return [client('final_payment_due')];
    case 'ready_to_ship':
      return [client('paid_ships_soon'), owner('payment_received')];
    case 'shipped':
      return [client('shipped')];
    case 'delivered':
      // Paid in full for files: they're ready. Otherwise the package arrived.
      return from === 'awaiting_final_payment'
        ? [client('files_ready'), owner('payment_received')]
        : [client('delivered')];
    case 'canceled':
      // The system only ever cancels a request whose quote expired (milestone 13b).
      if (actor === 'system') return [client('quote_expired'), owner('quote_expired')];
      return actor === 'client' ? [owner('canceled_by_client')] : [client('canceled')];
    case 'refunded':
      return [client('refunded')];
    default:
      return [];
  }
}
