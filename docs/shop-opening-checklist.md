# Opening the shop

The shop is built (milestones 12a to 12d) but stays closed: only the admin sees it until `SHOP_OPEN=true`. This list covers everything that only the owner can do before opening it. Work through it top to bottom.

## 1. The catalog

- [ ] **Packing types** (Admin → Shop → Packing): each real mailer and box, with its inside size and empty weight.
- [ ] **Products:**
  - a packing type, or "pickup only" for pieces too large to mail;
  - a packed **weight** on every option;
  - photos with alt text.
- [ ] Publish them. A product that ships can't be published without its packing type and weights.
- [ ] **Customizable items** (milestone 14b): tick "Customers can request colors or a design" on the sunglasses and the greeting card, and say in each description how long a made-to-order piece takes. Stock is how many you're willing to make.

## 2. Wording

Done in milestone 14b (drafts approved by the owner, 2026-11-30):

- [x] `copy.ts`: the shop's intro, empty, and pickup lines, and the customization box.
- [x] The order confirmation email (`orders.emails.ts`), and the owner's "New order" email.
- [x] The tree lines on the home page, footer, and Giving page now include shop orders.
- [x] Terms: section 5E (shop sales are final, except damage or loss; tree money after delivery), 7C (shop shipping), 8 (requests and photos), and the tree lines in 5D and 6. No local pickup for now.
- [x] Privacy policy: section 1H (shop orders, requests, photos), the cart in `localStorage`, Shippo for shop orders, order references to Digital Humani, and the 25% line.

Still optional: a line telling customers how many trees their order planted (in the backlog, waiting for your wording).

## 3. Payments and money

- [ ] Stripe Dashboard → Settings → Payment methods → Link: turn off **Bank** and **Klarna** (delayed payments aren't handled; see the backlog).
- [ ] **Sales tax:** the terms say checkout doesn't collect it. Decide how to handle it with a professional before real sales.
- [ ] Stripe stays in **test mode**, so an open shop takes only test cards. Real sales need live Stripe, and with it live Shippo and Digital Humani production (all refused by the config today). The owner chose to go live before opening (2026-11-30): that's the next milestone.

## 4. Shipping and giving

- [ ] Rotate `SHIPPO_WEBHOOK_TOKEN`. The old one was shown in a terminal; update it in Render and in Shippo's webhook link.
- [ ] Confirm `PACKAGING_FEE_CENTS` and `DONATION_PERCENT` in Render. Both are your values; the current ones are placeholders.

## 5. Turn it on

1. Render → the API service → Environment: set `SHOP_OPEN` to `true`. The server refuses to start unless payments (Stripe) and shipping (Shippo) are also set up.
2. Logged out, open `/shop`: the products show, and "Add to cart" asks visitors to log in at checkout.
3. Place a test order end to end: shipping options, Stripe test card, then a label from the admin order page (void it afterwards).
