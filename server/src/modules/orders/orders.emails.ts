/**
 * Order emails. The confirmation (milestone 12b) is in the owner's words: drafted for the
 * shop's opening and approved by the owner (2026-11-30, milestone 14b). If a line is ever
 * replaced by a PLACEHOLDER again, that email isn't sent in production. The order's lines
 * and totals are filled in by the code.
 *
 * The owner's new-order alert (milestone 14b) lists the items and any requests for colors
 * or a design, so a custom piece can be started without opening the site first.
 */
import { buildEmail } from '../../lib/emailText.ts';
import { formatCents } from '../../lib/money.js';

export const ORDER_EMAIL_COPY = {
  confirmation: {
    subject: 'Thank you for your order',
    lines: [
      "Thank you for your order! I'm getting it ready, and I'll email you again when it's on its way.",
    ],
    /** Added when an item can be customized: where to add photos of the design. */
    customized:
      'You can add up to 3 photos of the colors or design you have in mind on your order page.',
    /** For a local pickup instead of the shipping line: how it's arranged. */
    pickup: "I'll email you to arrange a time and place to pick it up.",
  },
} as const;

interface EmailItem {
  productName: string;
  variantName: string;
  quantity: number;
  lineCents: number;
  customizable: boolean;
  customization: string | null;
}

const itemLine = (item: EmailItem) =>
  `${item.quantity} × ${item.productName} (${item.variantName}): ${formatCents(item.lineCents)}`;

/** The customer's request, under its item, or nothing. */
const requestLines = (item: EmailItem) =>
  item.customization ? [`  Your request: ${item.customization}`] : [];

export function orderConfirmationEmail(
  to: string,
  order: {
    id: number;
    items: EmailItem[];
    shippingCents: number;
    /** Sales tax (milestone 14d); the line is left out when there's none. */
    taxCents: number;
    pickup: boolean;
    /** What was paid, tax included. */
    totalCents: number;
    pageUrl: string;
  },
) {
  const copy = ORDER_EMAIL_COPY.confirmation;
  return buildEmail(to, copy.subject, [
    ...copy.lines,
    `Order #${order.id}:`,
    ...order.items.flatMap((item) => [itemLine(item), ...requestLines(item)]),
    order.pickup ? copy.pickup : `Shipping & packaging: ${formatCents(order.shippingCents)}`,
    ...(order.taxCents > 0 ? [`Sales tax: ${formatCents(order.taxCents)}`] : []),
    `Total: ${formatCents(order.totalCents)}`,
    ...(order.items.some((item) => item.customizable) ? [copy.customized] : []),
    `Your order: ${order.pageUrl}`,
  ]);
}

/** The owner's alert when an order is paid (one per admin account). */
export function ownerOrderEmail(
  to: string,
  order: {
    id: number;
    clientName: string;
    items: EmailItem[];
    pickup: boolean;
    totalCents: number;
    adminUrl: string;
  },
) {
  return buildEmail(to, `New order #${order.id}`, [
    `${order.clientName} placed order #${order.id} (${formatCents(order.totalCents)}${order.pickup ? ', local pickup' : ''}).`,
    ...order.items.flatMap((item) => [
      itemLine(item),
      ...(item.customization ? [`  Request: ${item.customization}`] : []),
    ]),
    `Open it: ${order.adminUrl}`,
  ]);
}
