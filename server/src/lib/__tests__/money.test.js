import { describe, it, expect } from 'vitest';
import {
  multiplyCents,
  assertCents,
  percentOfCents,
  splitDeposit,
  sumCents,
  formatCents,
  centsFromDecimal,
  taxShareCents,
  splitRefundCents,
} from '../money.js';

describe('assertCents', () => {
  it.each([0, 1, 123456])('accepts %i', (value) => {
    expect(assertCents(value)).toBe(value);
  });

  it.each([-1, 1.5, NaN, Infinity, '100', null, 2 ** 53])('rejects %s', (value) => {
    expect(() => assertCents(value)).toThrow(TypeError);
  });
});

describe('percentOfCents', () => {
  it.each([
    [10000, 25, 2500],
    [1001, 25, 250], // 250.25 -> rounds down
    [1002, 25, 251], // 250.50 -> rounds half up
    [1003, 25, 251], // 250.75 -> rounds up
    [1, 50, 1], // 0.5 cent -> rounds half up to 1
    [1, 49, 0],
    [0, 25, 0],
    [12345, 0, 0],
    [12345, 100, 12345],
    [10000, 33.33, 3333],
    [10001, 12.5, 1250], // 1250.125 -> 1250
  ])('%i cents x %s%% = %i', (amount, percent, expected) => {
    expect(percentOfCents(amount, percent)).toBe(expected);
  });

  it('handles large amounts exactly (no floating-point drift)', () => {
    // $9,999,999,999.99 at 25%
    expect(percentOfCents(999_999_999_999, 25)).toBe(250_000_000_000);
  });

  it.each([-1, 100.01, NaN])('rejects percent %s', (percent) => {
    expect(() => percentOfCents(1000, percent)).toThrow(RangeError);
  });

  it('rejects more than two decimal places', () => {
    expect(() => percentOfCents(1000, 12.345)).toThrow(/two decimal/);
  });

  it('rejects non-integer cents', () => {
    expect(() => percentOfCents(10.5, 25)).toThrow(TypeError);
  });
});

describe('splitDeposit', () => {
  it('splits so deposit + balance always equals the total', () => {
    for (const total of [0, 1, 99, 1001, 12345, 99999]) {
      for (const pct of [0, 25, 33.33, 50, 100]) {
        const { depositCents, balanceCents } = splitDeposit(total, pct);
        expect(depositCents + balanceCents).toBe(total);
        expect(balanceCents).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('rounds the deposit half up and gives the remainder to the balance', () => {
    expect(splitDeposit(1001, 50)).toEqual({ depositCents: 501, balanceCents: 500 });
  });
});

describe('sumCents', () => {
  it('adds integer cents', () => {
    expect(sumCents([100, 250, 1])).toBe(351);
    expect(sumCents([])).toBe(0);
  });

  it('refuses floats', () => {
    expect(() => sumCents([100, 0.5])).toThrow(TypeError);
  });
});

describe('centsFromDecimal', () => {
  it.each([
    ['7.58', 758],
    ['12', 1200],
    ['0.5', 50],
    ['0.05', 5],
    [' 3.10 ', 310],
    ['0', 0],
    ['999999999.99', 99_999_999_999],
  ])('reads %j as %i cents', (text, cents) => {
    expect(centsFromDecimal(text)).toBe(cents);
  });

  it.each(['', '1.234', '-1.00', '1e3', '.5', 'abc', '1,000.00'])('refuses %j', (text) => {
    expect(() => centsFromDecimal(text)).toThrow(TypeError);
  });

  it('refuses anything that is not text', () => {
    expect(() => centsFromDecimal(7.58)).toThrow(TypeError);
    expect(() => centsFromDecimal(null)).toThrow(TypeError);
  });
});

describe('formatCents', () => {
  it('formats for display', () => {
    expect(formatCents(123456)).toBe('$1,234.56');
    expect(formatCents(5)).toBe('$0.05');
  });
});

describe('multiplyCents', () => {
  it('multiplies a unit price by a whole quantity', () => {
    expect(multiplyCents(450, 3)).toBe(1350);
    expect(multiplyCents(450, 0)).toBe(0);
  });

  it('refuses fractions, negatives, and overflow', () => {
    expect(() => multiplyCents(4.5, 2)).toThrow(TypeError);
    expect(() => multiplyCents(450, 1.5)).toThrow(/quantity/);
    expect(() => multiplyCents(450, -1)).toThrow(/quantity/);
    expect(() => multiplyCents(Number.MAX_SAFE_INTEGER, 2)).toThrow(/total/);
  });
});

describe('sales tax on refunds (milestone 14d)', () => {
  const paid = { baseCents: 10_000, taxCents: 888, refundedBaseCents: 0, refundedTaxCents: 0 };

  it('gives back tax in proportion, rounded half up', () => {
    expect(taxShareCents({ refundCents: 5_000, ...paid })).toBe(444);
    expect(taxShareCents({ refundCents: 1, ...paid })).toBe(0); // 0.0888
    expect(taxShareCents({ refundCents: 6, ...paid })).toBe(1); // 0.5328
    expect(taxShareCents({ refundCents: 0, ...paid })).toBe(0);
  });

  it('gives back all the remaining tax with the last of the amount', () => {
    expect(taxShareCents({ refundCents: 10_000, ...paid })).toBe(888);
    const after = { ...paid, refundedBaseCents: 3_333, refundedTaxCents: 296 };
    expect(taxShareCents({ refundCents: 6_667, ...after })).toBe(592);
    // A rounding that would overshoot is capped by what's left.
    const nearlyAll = { ...paid, refundedBaseCents: 9_000, refundedTaxCents: 888 };
    expect(taxShareCents({ refundCents: 500, ...nearlyAll })).toBe(0);
  });

  it('takes no tax from an untaxed payment', () => {
    const untaxed = { ...paid, taxCents: 0 };
    expect(taxShareCents({ refundCents: 2_500, ...untaxed })).toBe(0);
    expect(splitRefundCents({ grossCents: 2_500, ...untaxed })).toEqual({
      baseCents: 2_500,
      taxCents: 0,
    });
  });

  it('refuses a refund bigger than what is left, or bad amounts', () => {
    expect(() => taxShareCents({ refundCents: 10_001, ...paid })).toThrow(/left/);
    expect(() => taxShareCents({ refundCents: 1.5, ...paid })).toThrow(TypeError);
    expect(() => taxShareCents({ refundCents: 1, ...paid, refundedTaxCents: 889 })).toThrow(
      /more was refunded/,
    );
    expect(() => taxShareCents({ refundCents: 1, ...paid, refundedBaseCents: 10_001 })).toThrow(
      /more was refunded/,
    );
    expect(() => splitRefundCents({ grossCents: -1, ...paid })).toThrow(TypeError);
  });

  it('splits a refund Stripe reports with its tax', () => {
    expect(splitRefundCents({ grossCents: 5_444, ...paid })).toEqual({
      baseCents: 5_000,
      taxCents: 444,
    });
    expect(splitRefundCents({ grossCents: 10_888, ...paid })).toEqual({
      baseCents: 10_000,
      taxCents: 888,
    });
    const after = { ...paid, refundedBaseCents: 5_000, refundedTaxCents: 444 };
    expect(splitRefundCents({ grossCents: 5_444, ...after })).toEqual({
      baseCents: 5_000,
      taxCents: 444,
    });
    // Capped at the tax left.
    const taxGone = { ...paid, refundedBaseCents: 1_000, refundedTaxCents: 888 };
    expect(splitRefundCents({ grossCents: 2_000, ...taxGone })).toEqual({
      baseCents: 2_000,
      taxCents: 0,
    });
  });

  it('keeps a refund beyond what was paid as amount (never invents tax)', () => {
    expect(splitRefundCents({ grossCents: 11_000, ...paid })).toEqual({
      baseCents: 10_112,
      taxCents: 888,
    });
    const nothing = { baseCents: 0, taxCents: 0, refundedBaseCents: 0, refundedTaxCents: 0 };
    expect(splitRefundCents({ grossCents: 0, ...nothing })).toEqual({
      baseCents: 0,
      taxCents: 0,
    });
  });
});
