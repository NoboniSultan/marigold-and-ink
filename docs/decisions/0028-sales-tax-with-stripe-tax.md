# 28. Sales tax with Stripe Tax

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

Checkout didn't collect sales tax, and the terms said so. Before going live, the owner chose Stripe Tax (2026-11-30): Stripe works out the tax from the customer's address and adds it on its payment page. The owner is registered to collect sales tax in New York. Stripe only charges tax where the account has a registration, and comes to $0 everywhere else.

Every amount on the site was the full price: payments, orders, refunds, the tree share, and the monthly report. Tax added on top changes what Stripe charges and refunds. It must never count as income, raise the tree amount, or be refunded wrongly.

The owner decided (2026-12-01) to go with the recommendations below. Which tax codes apply, and whether a deposit is taxable, are questions for their tax professional. The code makes both easy to change.

## Decision

- **A switch, `STRIPE_TAX=on|off`** (off unless set). Stripe refuses tax requests until Stripe Tax is activated in each mode, so it's turned on once the Dashboard is ready. It needs payments on.
- **Tax added on top at checkout:**
  - Every line is `tax_behavior: exclusive`, with `automatic_tax[enabled]`, on commission deposits and balances and on shop orders.
  - Items use Stripe's preset product tax code unless the owner sets `STRIPE_TAX_CODE_DIGITAL` (digital commissions) or `STRIPE_TAX_CODE_SHOP` (shop items).
  - Shipping lines carry Stripe's shipping code, `txcd_92010001`.
- **Tax on each payment.** A deposit and a balance each carry their own tax, worked out by Stripe for that payment.
- **Taxed where it goes.** For a shipped order or a physical commission's balance, the delivery address we already have goes to a Stripe customer record, which Stripe Tax uses first.
  - There's one record per account and mode, in a new `stripe_customers` table, updated with the latest address.
  - Otherwise Stripe's page asks for the billing address it needs.
  - We send the address rather than collecting it again on Stripe's page, so customers don't type it twice and the tax matches the label.
- **Every stored amount stays before tax.** The tax is kept beside it, in `payments.tax_cents` (on a refund row, the tax it gave back), `orders.tax_cents`, and `order_refunds.tax_cents`. Refund limits, the tree amount, and sales figures keep working on the amounts before tax.
- **The webhook reads the tax.** `total_details.amount_tax` is recorded when a payment arrives, and the amount check becomes "total minus tax equals what we expected".
- **Refunds give back their share of the tax.** `taxShareCents` (lib/money.js, 100% covered) works it out:
  - the share is in proportion, rounded half up;
  - the refund that returns the last of a payment returns the last of its tax.
  - A refund made in the Stripe Dashboard arrives with tax included, and `splitRefundCents` splits it the same way.
  - Stripe adjusts its own tax reports for refunds of Checkout payments.
- **Shown on its own.**
  - Order pages, the confirmation email, and commission payments show the tax.
  - The monthly report and CSV have "Sales tax collected" and "Sales tax refunded" columns, and sales leave tax out.
  - A line under the pay buttons says tax is added on the payment page (only while it's on).
- **Privacy and terms.**
  - Stripe receives the billing address (if its page asks) and, for shipped orders, the name and shipping address. Account deletion deletes the Stripe customer record.
  - Terms 4C now says tax is calculated and added at checkout, and refunded with the refunded amount. The tree share is calculated before tax.

## Consequences

- Tax is collected in New York (and anywhere the owner registers later) without code changes, and kept out of income and the tree amount.
- Stripe Tax costs a fee per transaction where it calculates tax (see stripe.com/tax/pricing). The owner files and pays the tax; Stripe's Tax reports help with that.
- Payments made before this have `tax_cents` 0, so nothing changes for them.
- A deposit is taxed on its own. If the owner's professional says deposits shouldn't be, a follow-up can turn tax off for deposits and charge it all with the balance.
