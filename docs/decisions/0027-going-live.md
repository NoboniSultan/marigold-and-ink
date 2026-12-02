# 27. Going live: test and real money, and quotes at the owner's price

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Until now the site could only take test money. The config refused live Stripe keys, live Shippo tokens, and Digital Humani's production environment (ADRs 0012, 0017, 0018, 0022). The owner has activated their Stripe account and wants to go live: real payments, real postage, real trees.

Three problems came up:

- **A mix-up is easy.** A live Stripe key with a test Shippo token would take real money and buy labels that ship nothing. A test-mode webhook reaching the live site could act on live records, or the reverse.
- **Every payment so far is test money.** The monthly report and the public tree count on the Giving page would count it as real. A pending test donation would be sent to Digital Humani's production environment as real trees, invoiced to the owner.
- **Commission prices were placeholders.** Quotes were computed from seeded sample prices and then adjusted. The owner prefers to price each request after reading it.

The owner decided (2026-11-30) to go with the recommendations below. They chose to add Stripe Tax in a separate milestone (14d, tax added at checkout), and to go live after it.

## Decision

- **An explicit switch, `PAYMENTS_MODE=test|live`.** It's `test` unless set, so real money is only taken on purpose. Every key must agree with it, and the server refuses to start otherwise:
  - In test mode, only `sk_test_`/`rk_test_` keys, `shippo_test_` tokens, and Digital Humani's `sandbox` are accepted (as before).
  - In live mode, only `sk_live_`/`rk_live_`, `shippo_live_`, and `production`. Live mode also needs Stripe switched on and runs in production only, so development can never take real money.
- **Webhook events from the other mode are ignored.** Each Stripe event says whether it's live. One that doesn't match `PAYMENTS_MODE` is logged and answered 200 (so Stripe stops resending it), and nothing is recorded.
- **Records are marked with their mode.** A new `livemode` column on `payments`, `orders`, and `donations`.
  - Every existing row is marked test, which is safe because live keys were refused until now.
  - New payments and orders take the current mode. A refund copies its payment's mode, and a donation copies its payment's or order's.
- **The current mode is all that counts.** The monthly report, the public tree count, the admin's donations list, and tree requests only use the current mode's records. In development everything is test, and in live production only real money shows. Test donations are never sent to Digital Humani's production environment.
- **Test records stay.** Nothing is deleted. Payments, orders, and their history are linked and protected (`ON DELETE RESTRICT`), and they're a harmless record of testing.
- **Quotes at the owner's price.**
  - `POST /commissions/:id/quote` takes `{ amountCents, description? }` and saves a draft with one line: the description (a short label for the owner) or "Commission". Writing again replaces the draft (the earlier one is kept as superseded).
  - The adjustment route (`PATCH`) is gone. Older drafts with an adjustment still send at the adjusted price.
  - The pricing rules stay, because they list the sizes, mediums, and options on the request form. `calculateQuote` no longer sets any price.
- **A runbook** (`docs/going-live.md`) lists the switch step by step: accounts, keys, the live webhook, one deploy with every setting, a real purchase and refund, and only then opening the shop.

## Consequences

- Going live is one deliberate change in Render. A half-switched setup can't start, and the error names the setting to fix.
- After the switch, the report and the Giving page start from zero real money and trees. The test history is still in the database, marked test.
- Switching back to test mode (for an emergency) is the same change in reverse. Live records stay marked live and drop out of the totals until live mode returns.
- The CLAUDE.md rules change. Payments are test-only outside production and live only with `PAYMENTS_MODE=live`. Commission prices come from the owner's quote, not the pricing engine.
- Stripe Tax (14d) touches the same payments and orders. It records tax separately so it never counts as income, gets a share of refunds, or counts toward the tree amount.
