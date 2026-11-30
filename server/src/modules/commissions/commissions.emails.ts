/**
 * Commission emails (milestone 13, ADR 0023).
 *
 * - To the client: the wording is the owner's (written 2026-11-29). If it's ever replaced by a
 *   PLACEHOLDER again, that email isn't queued in production (notifications.service.ts). The facts below the
 *   wording (amounts, the link) are filled in by the code. The shipped and delivered emails
 *   use the owner's shipping wording (shipping.emails.ts).
 * - To the owner: short alerts with the facts and a link to the admin page.
 */
import { longDateInBusinessZone } from '../../lib/businessTime.ts';
import { buildEmail } from '../../lib/emailText.ts';
import { formatCents } from '../../lib/money.js';
import type { ClientEmailKind, OwnerEmailKind } from './commissions.emailRules.ts';

/** The client emails written here (shipped and delivered use the shipping wording). */
type ClientKind = Exclude<ClientEmailKind, 'shipped' | 'delivered'>;

/** The owner's wording (2026-11-29). Edit it here; the facts below it are added by the code. */
export const COMMISSION_EMAIL_COPY: Record<ClientKind, { subject: string; lines: string[] }> = {
  quoted: {
    subject: 'Your Marigold & Ink quote is ready!',
    lines: [
      "Thank you for your patience! I've reviewed your request, and your quote is ready. To reserve your spot and get started, you can pay the deposit from your commission page. This quote is valid for 14 days.",
    ],
  },
  deposit_received: {
    subject: 'Your deposit is in. Thank you!',
    lines: [
      "Thank you! Your deposit has been received, and your commission is officially on my schedule. I'll let you know as soon as I start working on it.",
    ],
  },
  started: {
    subject: "I've started on your commission!",
    lines: [
      "Good news! I've started working on your commission. I'll keep you updated, and you'll hear from me again when it's ready for you to see.",
    ],
  },
  final_payment_due: {
    subject: 'Your commission is ready!',
    lines: [
      'Your commission is finished and ready for you! You can see it on your commission page and complete the final payment there.',
    ],
  },
  paid_ships_soon: {
    subject: 'Thank you! Your commission is paid in full',
    lines: [
      "Thank you for your final payment! I'll pack your piece with care and ship it soon. You'll get another email with tracking as soon as it's on its way.",
    ],
  },
  files_ready: {
    subject: 'Your files are ready to download!',
    lines: [
      'Thank you for your final payment! Your finished files are ready, and you can download them from your commission page anytime.',
    ],
  },
  canceled: {
    subject: 'Your Marigold & Ink commission has been canceled',
    lines: [
      "I'm sorry to let you know that your commission has been canceled. No payment was taken. If you have any questions, you can reach me at hello@noboni.art.",
    ],
  },
  refunded: {
    subject: 'Your refund is on its way',
    lines: [
      'Your refund has been issued to your original payment method. Please allow the processing time your bank or payment provider needs for it to appear.',
    ],
  },
  // Milestone 13b (the owner's wording, 2026-11-29). "3 more days" matches
  // QUOTE_REMINDER_DAYS_BEFORE in reminders.rules.ts: change them together.
  quote_expiring: {
    subject: 'Your Marigold & Ink quote expires soon',
    lines: [
      "Just a friendly reminder that your quote is valid for 3 more days. If you'd like to go ahead, you can pay the deposit from your commission page to reserve your spot.",
    ],
  },
  quote_expired: {
    subject: 'Your Marigold & Ink quote has expired',
    lines: [
      "Your quote has expired, so this request has been closed. I'd still love to create something for you! You're welcome to submit a new request anytime.",
    ],
  },
  final_payment_reminder: {
    subject: 'A reminder: your commission is ready',
    lines: [
      'Just a friendly reminder that your commission is finished and waiting for you! You can see it and complete the final payment on your commission page.',
    ],
  },
};

export interface CommissionFacts {
  id: number;
  quotedTotalCents: number | null;
  depositCents: number | null;
  balanceCents: number | null;
  quoteExpiresAt?: Date | null;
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
    case 'final_payment_reminder':
      return [`Balance due: ${money(c.balanceCents)}`];
    case 'quote_expiring':
      return [
        ...(c.quoteExpiresAt ? [`Valid until: ${longDateInBusinessZone(c.quoteExpiresAt)}`] : []),
        `Deposit to start: ${money(c.depositCents)}`,
      ];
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
    case 'quote_expired':
      return buildEmail(to, `Quote expired: ${request}`, [
        `The quote for ${request} (${clientName}) expired without a deposit, so the request was closed. ${clientName} was told and invited to send a new request.`,
        link,
      ]);
    case 'final_payment_overdue':
      return buildEmail(to, `Final payment still waiting: ${request}`, [
        `${clientName}'s final payment for ${request} (${money(c.balanceCents)}) has been waiting for 14 days. They've had two reminders.`,
        link,
      ]);
  }
}
