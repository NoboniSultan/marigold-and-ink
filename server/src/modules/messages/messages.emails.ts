/**
 * New-message emails (milestone 14, ADR 0025). They say a message is waiting and link to the
 * thread; the message itself stays on the site (it isn't put in the email or sent to Resend).
 */
import { buildEmail } from '../../lib/emailText.ts';

/** The owner's wording (2026-11-29). The link below it is added by the code. */
export const MESSAGE_EMAIL_COPY = {
  subject: 'You have a new message about your commission',
  lines: [
    "I've sent you a message about your commission. You can read it and reply on your commission page.",
  ],
};

export function clientMessageEmail(to: string, pageUrl: string) {
  return buildEmail(to, MESSAGE_EMAIL_COPY.subject, [
    ...MESSAGE_EMAIL_COPY.lines,
    `Your commission: ${pageUrl}`,
  ]);
}

/** The alert to the owner (one per admin account). */
export function ownerMessageEmail(
  to: string,
  {
    commissionId,
    clientName,
    adminUrl,
  }: { commissionId: number; clientName: string; adminUrl: string },
) {
  return buildEmail(to, `New message: request #${commissionId}`, [
    `${clientName} sent you a message about request #${commissionId}.`,
    `Open it: ${adminUrl}`,
  ]);
}
