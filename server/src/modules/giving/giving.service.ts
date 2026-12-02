/**
 * Giving (ADR 0013): a share of every fully paid commission, and of every delivered shop
 * order (milestone 12d, ADR 0022), plants trees through Digital Humani.
 *
 * 1. recordForFinalPayment: inside the Stripe webhook's transaction, the final payment
 *    records a pending donation of N trees. Nothing external happens yet, so a Digital
 *    Humani outage can never fail or delay a payment.
 * 2. requestPendingTrees: after the webhook commits (and when the server starts), each
 *    pending donation is sent to Digital Humani. It runs outside any long transaction:
 *    the attempt is stamped and committed first, so if the answer is lost, the next try
 *    asks Digital Humani how many trees it already has under our reference (one per
 *    commission or order) instead of planting twice.
 * 3. withheldForTreesCents: the refund flow never gives back tree money.
 *
 * Shop orders record their trees in recordForDeliveredOrder, in the transaction that marks
 * them delivered (an order refunded before it arrives never orders trees).
 */
import type { PoolClient } from 'pg';
import type { TreePlanter } from '../../adapters/digitalHumani.ts';
import { withTransaction } from '../../db/transaction.ts';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../errors/index.js';
import { todayInBusinessZone } from '../../lib/businessTime.ts';
import { logger } from '../../lib/logger.js';
import { isLive } from '../../lib/paymentMode.ts';
import { treesFor } from './giving.calculator.ts';
import * as givingRepository from './giving.repository.ts';

/** An attempt younger than this may still be in flight, so it's left alone. */
export const RETRY_AFTER_MINUTES = 5;

/**
 * Giving as the server runs it: the share (null while giving is off) and a way to ask for
 * pending trees once a transaction has committed. Passed to code that delivers shop orders.
 */
export interface GivingSetup {
  donationPercent: number | null;
  requestTrees?: () => Promise<unknown>;
}

/** The reference Digital Humani stores with a request: no personal data, ever. */
export function referenceFor(source: givingRepository.DonationSource): string {
  return `${source.kind}-${source.id}`;
}

/**
 * Called by the webhook, in its transaction, when a commission's final payment succeeds.
 * `donationPercent` is null when giving is off. Returns the donation's ID, or null when
 * giving is off, nothing is funded, or this payment already has its donation (a replay).
 */
export async function recordForFinalPayment(
  {
    commissionId,
    paymentId,
    totalCents,
  }: { commissionId: number; paymentId: number; totalCents: number },
  { client, donationPercent }: { client: PoolClient; donationPercent: number | null },
): Promise<number | null> {
  if (donationPercent === null) return null; // giving is off
  const { treeCount, donationCents } = treesFor(totalCents, donationPercent);
  if (treeCount === 0) return null;

  const charityId = await givingRepository.findActiveCharityId(client);
  if (charityId === null) {
    // The seed creates the active charity on every deploy, so this means a broken setup.
    // The payment still goes through; the error is loud so the owner can fix and re-plant.
    logger.error({ commissionId, paymentId }, 'no active charity: trees were not recorded');
    return null;
  }
  return givingRepository.insertTreeDonation(
    {
      paymentId,
      commissionId,
      charityId,
      percentage: donationPercent,
      baseAmountCents: totalCents,
      donationAmountCents: donationCents,
      treeCount,
    },
    client,
  );
}

export function withheldForTreesCents(commissionId: number, { client }: { client: PoolClient }) {
  return givingRepository.withheldForTreesCents(commissionId, client);
}

/**
 * Called when a shop order is delivered, in that transaction (milestone 12d). The share is
 * of the items only, never shipping. Returns the donation's ID, or null when giving is off,
 * nothing is funded, or the order already has its donation.
 */
export async function recordForDeliveredOrder(
  { orderId, subtotalCents }: { orderId: number; subtotalCents: number },
  { client, donationPercent }: { client: PoolClient; donationPercent: number | null },
): Promise<number | null> {
  if (donationPercent === null) return null; // giving is off
  const { treeCount, donationCents } = treesFor(subtotalCents, donationPercent);
  if (treeCount === 0) return null;

  const charityId = await givingRepository.findActiveCharityId(client);
  if (charityId === null) {
    logger.error({ orderId }, 'no active charity: trees were not recorded');
    return null;
  }
  return givingRepository.insertOrderTreeDonation(
    {
      orderId,
      charityId,
      percentage: donationPercent,
      baseAmountCents: subtotalCents,
      donationAmountCents: donationCents,
      treeCount,
    },
    client,
  );
}

/** An order's tree money (12d), which a refund never gives back. */
export function withheldForOrderTreesCents(
  orderId: number,
  { client }: { client?: PoolClient } = {},
) {
  return givingRepository.withheldForOrderTreesCents(orderId, client);
}

/** An order's trees, for its admin page. */
export async function orderTrees(orderId: number) {
  const donation = await givingRepository.treeDonationForOrder(orderId);
  return donation && donation.treeCount !== null
    ? { count: donation.treeCount, status: donation.status, amountCents: donation.amountCents }
    : null;
}

/** Sends every pending donation's trees. Never throws: failures stay pending for next time. */
export async function requestPendingTrees(
  planter: TreePlanter | null | undefined,
): Promise<{ requested: number; failed: number }> {
  const result = { requested: 0, failed: 0 };
  if (!planter) return result;

  for (const id of await givingRepository.listPendingTreeDonationIds(isLive())) {
    try {
      if (await requestOne(id, planter)) result.requested += 1;
    } catch (err) {
      result.failed += 1;
      logger.warn({ err, donationId: id }, 'tree request failed; it stays pending for a retry');
    }
  }
  return result;
}

/** One donation. Returns true if it is now requested, false if another attempt owns it. */
async function requestOne(id: number, planter: TreePlanter): Promise<boolean> {
  // Claim and stamp the attempt in its own short transaction, committed before calling out.
  const donation = await withTransaction((tx) =>
    givingRepository.claimForRequest(id, RETRY_AFTER_MINUTES, tx),
  );
  if (!donation) return false;

  const reference = referenceFor(donation.source);
  // Tried before without hearing back: the request may have gone through. Digital Humani
  // can't list requests, but it counts the trees under a reference, and each commission
  // and order has its own. Whatever is already there counts toward this donation.
  const alreadyRequested = donation.requestAttemptedAt ? await planter.countTrees(reference) : 0;
  const missing = donation.treeCount - alreadyRequested;
  const requestId =
    missing > 0 ? (await planter.plantTrees({ treeCount: missing, reference })).uuid : null;

  await givingRepository.markRequested(donation.id, requestId);
  logger.info(
    {
      donationId: donation.id,
      source: donation.source,
      trees: donation.treeCount,
      alreadyRequested,
    },
    'trees requested through Digital Humani',
  );
  return true;
}

/** GET /giving: the public total for the Giving page. */
export async function getPublicTotals(): Promise<{ trees: number }> {
  return { trees: await givingRepository.treesFunded(isLive()) };
}

/**
 * The charity donations are recorded against: the owner's choice in milestone 8, One Tree
 * Planted's projects, reached through Digital Humani. The seed runs this on every deploy.
 */
export const DEFAULT_CHARITY = Object.freeze({
  name: 'One Tree Planted (through Digital Humani)',
  description: 'Trees planted through Digital Humani, with One Tree Planted as the partner.',
  websiteUrl: 'https://onetreeplanted.org',
});

export function ensureCharity() {
  return givingRepository.ensureActiveCharity(DEFAULT_CHARITY);
}

// --- The admin screens (milestone 9) ---

/** A commission's trees, for its admin page: the money held back, and the donation's state. */
export async function treeSummary(commissionId: number) {
  const [withheldForTreesCents, donation] = await Promise.all([
    givingRepository.withheldForTreesCents(commissionId),
    givingRepository.treeDonationForCommission(commissionId),
  ]);
  return {
    withheldForTreesCents,
    trees:
      donation && donation.treeCount !== null
        ? { count: donation.treeCount, status: donation.status }
        : null,
  };
}

export async function listDonations({
  status,
  page,
  pageSize,
}: {
  status?: givingRepository.DonationRecord['status'];
  page: number;
  pageSize: number;
}) {
  const { donations, total } = await givingRepository.listDonations({
    status,
    livemode: isLive(),
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return { donations, meta: { page, pageSize, total } };
}

/**
 * Records that the planting partner's invoice was paid, for several donations at once (one
 * invoice usually covers several commissions). All or nothing: every donation must exist
 * and be owed, and the payout date can't be in the future (the shop's time zone).
 */
export async function markDonationsPaid(
  {
    donationIds,
    payoutDate,
    receiptReference,
  }: { donationIds: number[]; payoutDate: string; receiptReference: string },
  { now = new Date() }: { now?: Date } = {},
) {
  if (payoutDate > todayInBusinessZone(now)) {
    throw new BusinessRuleError("The payout date can't be in the future", {
      code: 'PAYOUT_DATE_IN_FUTURE',
    });
  }
  const ids = [...new Set(donationIds)];
  return withTransaction(async (tx) => {
    const found = await givingRepository.lockDonations(ids, tx);
    const missing = ids.filter((id) => !found.some((d) => d.id === id));
    if (missing.length > 0) {
      throw new NotFoundError('Some of these donations do not exist', {
        code: 'DONATION_NOT_FOUND',
        details: { donationIds: missing },
      });
    }
    const notOwed = found.filter((d) => d.status !== 'owed');
    if (notOwed.length > 0) {
      throw new ConflictError('Only owed donations can be marked paid', {
        code: 'DONATION_NOT_OWED',
        details: { donations: notOwed.map((d) => ({ id: d.id, status: d.status })) },
      });
    }
    return givingRepository.markPaid(ids, { payoutDate, receiptReference }, tx);
  });
}

export function monthlyGiving(year: number, timeZone: string) {
  return givingRepository.monthlyGiving(year, timeZone, isLive());
}
