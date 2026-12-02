# Going live

How to switch the site from test money to real money ([ADR 0027](decisions/0027-going-live.md)). Work through it top to bottom. The switch itself (part 3) is one change in Render. The shop opens only after a real purchase has gone through (part 5).

**Before you start:** Stripe Tax set up and switched on in test mode ([setup guide, section 7](setup-stripe.md#7-sales-tax-stripe-tax-milestone-14d)), and every item in [the shop opening checklist](shop-opening-checklist.md) done.

## 1. Your accounts

- [x] **Stripe:** account activated (business details, bank account, identity check).
- [x] **Stripe, live mode** (done by the owner, 2026-12-02) (the Dashboard's test/live toggle; live mode has its own settings):
  - Settings → Payment methods → Link: turn off **Bank** and **Klarna** (delayed payments aren't handled).
  - Settings → Public details: the business name and statement descriptor customers see on their card statement.
  - Developers → API keys: the live **secret key** (`sk_live_…`). Don't paste it anywhere but Render.
  - Developers → Webhooks → Add endpoint, in live mode:
    - URL `https://noboni.art/api/v1/webhooks/stripe`;
    - events `checkout.session.completed`, `checkout.session.expired`, `refund.created`, `refund.updated`, `refund.failed`.
    - Copy its **signing secret** (`whsec_…`). It's different from the test endpoint's.
- [ ] **Shippo:**
  - [x] add a payment method (real labels are charged to it; done, 2026-12-02);
  - the live API token: Shippo → **Settings → Advanced → API** (or **API** in the left menu) → under **Live token**, generate one and copy it (`shippo_live_…`). Don't paste it anywhere but Render, in part 3;
  - the tracking webhook: Shippo → **Settings → Webhooks** → **Add webhook**: event **Track Updated**, mode **Live**, the same URL as the test one (`https://noboni.art/api/v1/webhooks/shippo?token=` plus your `SHIPPO_WEBHOOK_TOKEN`).
- [ ] **Digital Humani:** nothing to apply for; every account has a production environment. Sign in at <https://my.digitalhumani.com> (the production dashboard, not `my.sandbox…`), open **Developer**, and copy the production API key and the enterprise ID ([setup guide, Going live](setup-digital-humani.md#going-live)). Real trees are invoiced to you.
- [ ] **Sales tax:** your New York Certificate of Authority is issued (2026-12-02). In Stripe's **live** mode, set up Tax and add your New York registration ([setup guide, section 7](setup-stripe.md#7-sales-tax-stripe-tax-milestone-14d)). `STRIPE_TAX=on` stays set in Render.

## 2. Your business values (Render → the API service → Environment)

These are yours to set. All four are confirmed:

- [x] `DEPOSIT_PERCENT`: the share of a quote paid up front. **50** (confirmed 2026-12-02).
- [x] `COMMISSION_REVISION_LIMIT`: revisions included in a commission. **2** (confirmed 2026-12-02).
- [x] `DONATION_PERCENT`: the share that goes to trees. **25** (confirmed 2026-12-02).
- [x] `PACKAGING_FEE_CENTS`: added to every shipment's postage, in cents. **400** ($4, confirmed 2026-12-02); check Render has `400`.

Commission prices: you write each quote's price on the admin commission page, so there's no price list to set.

## 3. The switch (one change in Render)

In Render → the API service → Environment, change all of these together, then **Save, rebuild, and deploy** once:

| Setting | Live value |
| --- | --- |
| `PAYMENTS_MODE` | `live` |
| `STRIPE_SECRET_KEY` | `sk_live_…` |
| `STRIPE_WEBHOOK_SECRET` | the live endpoint's `whsec_…` |
| `SHIPPO_API_KEY` | `shippo_live_…` |
| `DIGITALHUMANI_API_KEY`, `DIGITALHUMANI_ENTERPRISE_ID` | the production ones |
| `DIGITALHUMANI_ENVIRONMENT` | `production` |

The server refuses to start with anything mixed (a test key in live mode, say), and the deploy log names the setting. Fix it and deploy again. Until a deploy succeeds, the previous one keeps serving the site.

## 4. Check it

- [ ] The site loads without the "Demo mode" banner (it shows only while payments are in test mode); the admin's monthly report and the Giving page's tree count start from zero (the test history is kept, marked test).
- [ ] Stripe Dashboard (live) → Webhooks: the endpoint shows recent deliveries succeeding once you pay below.

## 5. A real purchase, then open the shop

1. While the shop is still closed (only you see it), buy the cheapest item with your own card, shipped to yourself.
2. Check:
   - the order page says paid;
   - you got the confirmation email and the "New order" email;
   - the payment is in Stripe's live Dashboard, with tax as expected.
3. Buy the label from the admin order page, then void it (Shippo refunds unused labels).
4. Refund the order from the admin order page and check the refund in Stripe.
5. Open the shop: set `SHOP_OPEN` to `true` in Render.
6. Logged out, open `/shop` and check the products show.

## Switching back (emergency)

Set `PAYMENTS_MODE=test`, put the test keys, the test token, and `sandbox` back, and deploy. Live records stay marked live and drop out of the totals until you switch to live again. Set `SHOP_OPEN=false` first if the shop is open.
