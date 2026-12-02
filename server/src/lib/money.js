/**
 * Money helpers. All amounts are integer cents; floats never touch money.
 * (0.1 + 0.2 !== 0.3 in floating point, so $0.10 + $0.20 would not equal $0.30.)
 */

/** Throws unless `value` is a non-negative integer number of cents. */
export function assertCents(value, name = 'amount') {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative integer number of cents, got ${value}`);
  }
  return value;
}

/**
 * `percent` of `amountCents`, rounded half up to the nearest cent, using integer math only.
 * Percentages may have up to two decimals (e.g. 33.33); they're converted to basis points
 * (1% = 100 bp) so the calculation never involves a fractional number of cents.
 *
 *   percentOfCents(1001, 25)  -> 250   (250.25 rounds down)
 *   percentOfCents(1002, 25)  -> 251   (250.5 rounds up)
 */
export function percentOfCents(amountCents, percent) {
  assertCents(amountCents);
  const basisPoints = Math.round(percent * 100);
  if (!Number.isFinite(percent) || basisPoints < 0 || basisPoints > 10_000) {
    throw new RangeError(`percent must be between 0 and 100, got ${percent}`);
  }
  if (Math.abs(percent * 100 - basisPoints) > 1e-9) {
    throw new RangeError(`percent may have at most two decimal places, got ${percent}`);
  }
  // amount * bp / 10000, rounded half up: add half the divisor before integer division.
  return Math.floor((amountCents * basisPoints + 5_000) / 10_000);
}

/**
 * Splits a total into a deposit (`depositPercent` of the total, rounded half up) and a
 * balance (the exact remainder), so deposit + balance always equals the total to the cent.
 */
export function splitDeposit(totalCents, depositPercent) {
  const depositCents = percentOfCents(totalCents, depositPercent);
  return { depositCents, balanceCents: totalCents - depositCents };
}

/**
 * Sales tax on refunds (milestone 14d, ADR 0028). A payment is stored as its amount before
 * tax plus the tax Stripe added. A refund gives back its share of that tax, in proportion,
 * and the refund that returns the last of the amount returns the last of the tax, so the
 * refunds of a payment never give back more or less tax than it took.
 *
 * `refunded*` are what earlier refunds of the same payment already gave back (or are
 * giving back).
 */
function remainingOf({ baseCents, taxCents, refundedBaseCents, refundedTaxCents }) {
  assertCents(baseCents, 'base');
  assertCents(taxCents, 'tax');
  const base = baseCents - assertCents(refundedBaseCents, 'refunded base');
  const tax = taxCents - assertCents(refundedTaxCents, 'refunded tax');
  if (base < 0 || tax < 0) throw new RangeError('more was refunded than was paid');
  return { base, tax };
}

/** a * b / c, rounded half up, in integers (c > 0). */
const mulDivRound = (a, b, c) => Math.floor((a * b * 2 + c) / (c * 2));

/**
 * The tax to give back with a refund of `refundCents` (before tax):
 *
 *   taxShareCents({ refundCents: 5000, baseCents: 10000, taxCents: 888,
 *                   refundedBaseCents: 0, refundedTaxCents: 0 })  -> 444
 */
export function taxShareCents({ refundCents, ...payment }) {
  assertCents(refundCents, 'refund');
  const remaining = remainingOf(payment);
  if (refundCents > remaining.base) throw new RangeError('refund is more than what is left');
  if (refundCents === remaining.base) return remaining.tax;
  return Math.min(remaining.tax, mulDivRound(refundCents, payment.taxCents, payment.baseCents));
}

/**
 * Splits a refund Stripe reports (tax included, e.g. one made in the Stripe Dashboard) into
 * its amount before tax and its tax, in the payment's proportion:
 *
 *   splitRefundCents({ grossCents: 5444, baseCents: 10000, taxCents: 888,
 *                      refundedBaseCents: 0, refundedTaxCents: 0 })
 *     -> { baseCents: 5000, taxCents: 444 }
 */
export function splitRefundCents({ grossCents, ...payment }) {
  assertCents(grossCents, 'refund');
  const remaining = remainingOf(payment);
  if (grossCents >= remaining.base + remaining.tax) {
    // All that's left (or, from the Dashboard, more than we know of: kept as base).
    return {
      baseCents: grossCents - remaining.tax,
      taxCents: remaining.tax,
    };
  }
  // Here the payment had more than `grossCents` left, so its gross is above 0.
  const gross = payment.baseCents + payment.taxCents;
  const taxCents = Math.min(remaining.tax, mulDivRound(grossCents, payment.taxCents, gross));
  return { baseCents: grossCents - taxCents, taxCents };
}

/** Sums cents, refusing anything that isn't a non-negative integer. */
export function sumCents(amounts) {
  return amounts.reduce((total, amount) => total + assertCents(amount), 0);
}

/** A unit price times a whole quantity: multiplyCents(450, 3) -> 1350. Stays a safe integer. */
export function multiplyCents(unitCents, quantity) {
  assertCents(unitCents, 'unit price');
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new TypeError(`quantity must be a non-negative integer, got ${quantity}`);
  }
  return assertCents(unitCents * quantity, 'total');
}

/**
 * A decimal amount written as text, as payment and shipping services send it, to exact
 * cents without passing through a float: centsFromDecimal('7.58') -> 758,
 * centsFromDecimal('12') -> 1200, centsFromDecimal('0.5') -> 50.
 */
export function centsFromDecimal(text) {
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(typeof text === 'string' ? text.trim() : '');
  if (!match) throw new TypeError(`expected an amount like "12.34", got ${JSON.stringify(text)}`);
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

/** Formats cents for display: formatCents(123456) -> "$1,234.56". Never use for calculation. */
export function formatCents(amountCents, currency = 'USD', locale = 'en-US') {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amountCents / 100);
}
