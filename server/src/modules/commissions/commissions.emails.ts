/**
 * Commission emails (milestone 13, ADR 0023).
 *
 * - To the client: the wording is the owner's. Until it's written it reads PLACEHOLDER, and in
 *   production such an email is never queued (notifications.service.ts). The facts below the
 *   wording (amounts, the link) are filled in by the code. The shipped and delivered emails
 *   use the owner's shipping wording (shipping.emails.ts).
 * - To the owner: short alerts with the facts and a link to the admin page.
 */
import { buildEmail } from '../../lib/emailText.ts';
import { formatCents } from '../../lib/money.js';
import type { ClientEmailKind, OwnerEmailKind } from './commissions.emailRules.ts';

/** The client emails written here (shipped and delivered use the shipping wording). */
type ClientKind = Exclude<ClientEmailKind, 'shipped' | 'delivered'>;

const placeholder = (what: string) => ({
  subject: `PLACEHOLDER: subject of the ${what} email`,
  lines: [`PLACEHOLDER: the ${what} email.`],
});

export const COMMISSION_EMAIL_COPY: Record<ClientKind, { subject: string; lines: string[] }> = {
  quoted: placeholder('"your quote is ready" (pay the deposit to start)'),
  deposit_received: placeholder('"deposit received"'),
  started: placeholder('"work has started"'),
  final_payment_due: placeholder('"ready for the final payment"'),
  paid_ships_soon: placeholder('"paid in full, it will ship soon"'),
  files_ready: placeholder('"paid in full, your files are ready to download"'),
  canceled: placeholder('"your commission was canceled"'),
  refunded: placeholder('"your refund is on its way"'),
};

export interface CommissionFacts {
  id: number;
  quotedTotalCents: number | null;
  depositCents: number | null;
  balanceCents: number | null;
}

const money = (cents: number | null) => (cents === null ? '' : formatCents(cents));

/** The amounts a client email shows, by kind. */
function factLines(kind: ClientKind, c: CommissionFacts): string[] {
  switch (kind) {
    case 'quoted':
      return [`Total: ${money(c.quotedTotalCents)}`, `Deposit to start: ${money(c.depositCents)}`];
    case 'deposit_received':
      return [`Deposit paid: ${money(c.depositCents)}`];
    case 'final_payment_due':
      return [`Balance due: ${money(c.balanceCents)}`];
    default:
      return [];
  }
}

export function clientCommissionEmail(
  kind: ClientKind,
  to: string,
  commission: CommissionFacts,
  pageUrl: string,
) {
  const copy = COMMISSION_EMAIL_COPY[kind];
  return buildEmail(to, copy.subject, [
    ...copy.lines,
    ...factLines(kind, commission),
    `Your commission: ${pageUrl}`,
  ]);
}

export interface OwnerAlertFacts {
  commission: CommissionFacts & {
    size: string;
    medium: string;
    subjectCount: number;
    fulfillmentType: string;
    isRush: boolean;
    revisionCount: number;
    revisionLimit: number;
  };
  clientName: string;
  /** For payments: which one came in. */
  paid?: 'deposit' | 'final';
  reason?: string | null;
  adminUrl: string;
}

/** Alerts to the owner (one per admin account). */
export function ownerCommissionEmail(kind: OwnerEmailKind, to: string, facts: OwnerAlertFacts) {
  const { commission: c, clientName, adminUrl } = facts;
  const request = `request #${c.id}`;
  const link = `Open it: ${adminUrl}`;
  switch (kind) {
    case 'requested':
      return buildEmail(to, `New commission request #${c.id}`, [
        `${clientName} sent ${request}: ${c.size}, ${c.medium}, ${c.subjectCount} ${
          c.subjectCount === 1 ? 'subject' : 'subjects'
        }, ${c.fulfillmentType}${c.isRush ? ', rush' : ''}.`,
        link,
      ]);
    case 'revision_requested':
      return buildEmail(to, `Revision requested: ${request}`, [
        `${clientName} asked for a revision on ${request} (revision ${c.revisionCount + 1} of ${
          c.revisionLimit
        }).`,
        ...(facts.reason ? [`Their note: ${facts.reason}`] : []),
        link,
      ]);
    case 'canceled_by_client':
      return buildEmail(to, `Canceled: ${request}`, [
        `${clientName} canceled ${request}.`,
        ...(facts.reason ? [`Reason: ${facts.reason}`] : []),
        link,
      ]);
    case 'payment_received':
      return buildEmail(to, `Payment received: ${request}`, [
        facts.paid === 'deposit'
          ? `${clientName} paid the deposit for ${request} (${money(c.depositCents)}).`
          : `${clientName} paid the balance for ${request} (${money(c.balanceCents)}).`,
        link,
      ]);
  }
}
