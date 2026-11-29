/**
 * Tracking (milestone 11b, ADR 0017). Shippo's webhook only says "this tracking number
 * changed": the app then asks Shippo itself, with its own token, and trusts only that
 * answer. A daily check does the same for every package still on its way, in case a
 * webhook was missed.
 *
 * From the answer: the scans are saved, the commission moves to shipped at the carrier's
 * first scan and to delivered on delivery (as the system), the client is emailed for each,
 * and the owner is emailed once if the package is returned or can't be delivered. The
 * emails are queued in the same transaction (milestone 13, ADR 0023).
 */
import { timingSafeEqual, createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { EmailMessage } from '../../adapters/email.ts';
import { ShippingProviderError, type ShippingSetup } from '../../adapters/shippo.ts';
import { config } from '../../config/env.js';
import { withTransaction } from '../../db/transaction.ts';
import { NotFoundError, UnauthorizedError } from '../../errors/index.js';
import { logger } from '../../lib/logger.js';
import * as shippingRepository from './shipping.repository.ts';
import { ownerHandler, type OwnerRef } from './shipping.owners.ts';
import type { GivingSetup } from '../giving/giving.service.ts';
import * as notificationsService from '../notifications/notifications.service.ts';
import * as usersService from '../users/users.service.ts';
import * as labelsRepository from './shipping.labels.repository.ts';
import type { LabelRecord } from './shipping.labels.repository.ts';
import {
  deliveredEmail,
  deliveryProblemEmail,
  shippedEmail,
  type PackageFacts,
} from './shipping.emails.ts';
import {
  TRACKED_STATUSES,
  isDeliveryProblem,
  trackingCarrier,
  trackingMoves,
} from './shipping.rules.ts';
import { requireShipping, viaProvider, type Setup } from './shipping.guards.ts';

// --- Emails (queued in the change's transaction, sent once it commits: ADR 0023) ---

const siteUrl = () => config.publicUrl ?? '';

function factsFor(label: LabelRecord | null, pageUrl: string): PackageFacts | null {
  if (!label) return null;
  return {
    carrier: label.carrier,
    serviceName: label.serviceName,
    trackingNumber: label.trackingNumber,
    trackingUrl: label.trackingUrl,
    pageUrl,
  };
}

/** What a label belongs to. */
function ownerOf(label: LabelRecord): OwnerRef {
  return label.orderId !== null
    ? { kind: 'order', id: label.orderId }
    : { kind: 'commission', id: label.commissionId! };
}

/**
 * The email telling a client their package shipped or was delivered, with its tracking when
 * the shipment has a label in use (commissions and shop orders alike).
 */
export async function packageEmail(
  {
    to,
    status,
    shipmentId,
    pageUrl,
  }: { to: string; status: 'shipped' | 'delivered'; shipmentId: number | null; pageUrl: string },
  client?: PoolClient,
): Promise<EmailMessage> {
  const labels = shipmentId ? await labelsRepository.listForShipment(shipmentId, client) : [];
  const facts = factsFor(labels.find((l) => l.voidedAt === null) ?? null, pageUrl);
  return status === 'shipped'
    ? shippedEmail(to, facts, pageUrl)
    : deliveredEmail(to, facts, pageUrl);
}

/** A physical commission's shipped or delivered email (commissions.notifications.ts). */
export async function commissionPackageEmail(
  commission: { id: number },
  status: 'shipped' | 'delivered',
  to: string,
  client: PoolClient,
): Promise<EmailMessage> {
  const shipment = await shippingRepository.findByCommission(commission.id, client);
  return packageEmail(
    {
      to,
      status,
      shipmentId: shipment?.id ?? null,
      pageUrl: `${siteUrl()}/commissions/${commission.id}`,
    },
    client,
  );
}

/** The owner hears, once, that a package was returned or can't be delivered. */
async function queueProblemAlert(label: LabelRecord, client: PoolClient) {
  const owner = ownerOf(label);
  for (const admin of await usersService.findAdmins({ client })) {
    await notificationsService.queueEmail(
      'shipping.delivery_problem',
      deliveryProblemEmail(admin.email, {
        what: `${owner.kind} #${owner.id}`,
        trackingNumber: label.trackingNumber,
        status: label.trackingStatus as 'returned' | 'failure',
        details: label.trackingDetails,
        adminUrl: ownerHandler(owner.kind).adminUrl(owner.id),
      }),
      { userId: admin.id, client },
    );
  }
}

// --- Reading tracking from the shipping service ---

const REASONS = {
  shipped: 'The carrier scanned the package',
  delivered: 'The carrier delivered the package',
} as const;

/**
 * Asks the shipping service where one label's package is and applies the answer. Throws
 * if the shipping service can't be reached (the webhook then answers 5xx and is retried).
 */
export async function refreshLabel(
  labelId: number,
  { shipping, giving }: { shipping: ShippingSetup; giving: GivingSetup },
): Promise<void> {
  const label = await labelsRepository.findById(labelId);
  if (!label || label.voidedAt) return;
  let info;
  try {
    info = await shipping.provider.track(trackingCarrier(label.carrier), label.trackingNumber);
  } catch (err) {
    // Shippo answers 400 for a number it can't track (yet), such as a test-mode label: no
    // news, not an outage.
    if (err instanceof ShippingProviderError && err.status === 400) {
      logger.warn({ labelId }, 'the shipping service cannot track this label yet');
      return;
    }
    throw err;
  }

  const owner = ownerOf(label);
  const handler = ownerHandler(owner.kind);
  const outcome = await withTransaction(async (tx) => {
    const state = await handler.lock(owner.id, tx);
    const current = await labelsRepository.findById(labelId, tx);
    if (!current || current.voidedAt) return null; // voided meanwhile
    await labelsRepository.insertEvents(labelId, info.scans, tx);
    await labelsRepository.updateTracking(labelId, info, tx);

    // Each move queues its client email here, in this transaction (ADR 0023).
    const moved = trackingMoves(handler.stage(state), info.status);
    for (const toStatus of moved) {
      await handler.move(
        owner.id,
        toStatus,
        REASONS[toStatus],
        {
          trackingNumber: label.trackingNumber,
          trackingStatus: info.status,
        },
        tx,
        giving,
      );
    }
    if (
      isDeliveryProblem(info.status) &&
      (await labelsRepository.markProblemNotified(labelId, tx))
    ) {
      await queueProblemAlert(
        { ...current, trackingStatus: info.status, trackingDetails: info.details },
        tx,
      );
    }
    return { moved };
  });
  if (!outcome) return;

  // A delivered shop order recorded its trees in that transaction: request them now.
  if (outcome.moved.includes('delivered') && giving.requestTrees) {
    try {
      await giving.requestTrees();
    } catch (err) {
      logger.error({ err, labelId }, 'tree request after delivery failed');
    }
  }
}

// --- The webhook ---

function sameSecret(given: string, expected: string): boolean {
  // Hashing first gives equal lengths, so the comparison takes the same time either way.
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Checks the webhook link's secret. 404 while the webhook is off; 401 for a wrong one. */
export function checkWebhookToken(token: string | undefined, shipping: Setup): ShippingSetup {
  if (!shipping?.webhookToken) {
    throw new NotFoundError('Not found', { code: 'NOT_FOUND' });
  }
  if (!token || !sameSecret(token, shipping.webhookToken)) {
    throw new UnauthorizedError('Invalid webhook link', { code: 'WEBHOOK_TOKEN_INVALID' });
  }
  return shipping;
}

/**
 * A tracking webhook: only its tracking number is used, to find the label; everything
 * else is read from the shipping service. Unknown numbers and other events are ignored.
 */
export async function handleWebhook(
  body: { event: string; data?: { tracking_number?: string } | null },
  { shipping, giving }: { shipping: Setup; giving: GivingSetup },
): Promise<{ handled: boolean }> {
  const setup = requireShipping(shipping);
  const trackingNumber = body.data?.tracking_number;
  if (body.event !== 'track_updated' || !trackingNumber) return { handled: false };
  const labels = await labelsRepository.findActiveByTrackingNumber(trackingNumber);
  for (const label of labels) {
    // A 502 when Shippo can't answer: Shippo then sends the webhook again.
    await viaProvider(() => refreshLabel(label.id, { shipping: setup, giving }));
  }
  return { handled: labels.length > 0 };
}

// --- The daily check ---

/**
 * Refreshes every package still on its way, and the refunds of voided labels. Never
 * throws: one failure is logged and the rest carry on.
 */
export async function refreshAllTracking({
  shipping,
  giving,
}: {
  shipping: Setup;
  giving: GivingSetup;
}): Promise<{ labels: number; refunds: number; failed: number }> {
  const result = { labels: 0, refunds: 0, failed: 0 };
  if (!shipping) return result;
  try {
    for (const label of await labelsRepository.findToTrack(TRACKED_STATUSES)) {
      try {
        await refreshLabel(label.id, { shipping, giving });
        result.labels += 1;
      } catch (err) {
        result.failed += 1;
        logger.error({ err, labelId: label.id }, 'tracking check failed');
      }
    }
    for (const label of await labelsRepository.findPendingRefunds()) {
      try {
        const refund = await shipping.provider.getRefund(label.refundId!);
        if (refund.status !== label.refundStatus) {
          await labelsRepository.setRefundStatus(label.id, refund.status);
        }
        result.refunds += 1;
      } catch (err) {
        result.failed += 1;
        logger.error({ err, labelId: label.id }, 'refund check failed');
      }
    }
  } catch (err) {
    logger.error({ err }, 'tracking check failed');
  }
  if (result.labels + result.refunds + result.failed > 0) {
    logger.info(result, 'tracking checked');
  }
  return result;
}

/** The owner's "check tracking now": refreshes the label in use right away. */
export async function refreshOwner(
  owner: OwnerRef,
  { shipping, giving }: { shipping: Setup; giving: GivingSetup },
): Promise<void> {
  const setup = requireShipping(shipping);
  const shipment =
    owner.kind === 'commission'
      ? await shippingRepository.findByCommission(owner.id)
      : await shippingRepository.findByOrder(owner.id);
  const labels = shipment ? await labelsRepository.listForShipment(shipment.id) : [];
  const label = labels.find((l) => l.voidedAt === null);
  if (!label) throw new NotFoundError('This commission has no label', { code: 'LABEL_NOT_FOUND' });
  await viaProvider(() => refreshLabel(label.id, { shipping: setup, giving }));
}
