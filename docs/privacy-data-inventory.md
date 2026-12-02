# Privacy data inventory

What personal data the site collects, where it goes, and how long it stays, taken from the code. It's the factual basis for the privacy policy at `/privacy` (the owner's text, in `client/src/content/privacy.md`), not the policy itself. When this file changes, check the policy still matches.

**Keep it current:** any milestone that stores, logs, or sends new personal data updates this file in the same PR. Last checked at milestone 10.

## 1. Accounts (`users`, `auth_identities`)

| Data | Source | Notes |
| --- | --- | --- |
| Email address | Sign-up form or Google | Required; also the login. Stored case-insensitively. |
| Display name | Sign-up form, or the Google account's name | Up to 100 characters. |
| Password | Sign-up form | Stored only as a bcrypt hash. Google-only accounts have none. |
| Google account ID (`sub`) and Google email | Google sign-in | Only the ID, email, "email verified" flag, and name are read. No profile photo. |
| Role, email-verified date, created/updated dates | The app | |

**Self-service** (the account page, `/account`): see your details and commissions, change your name, password, and **email address** (confirmed by a code sent to the new address; the old address is told), **download your data** (a JSON file of the account and each commission with its history, quote, payments, and messages), and **delete the account**. A forgotten password is reset with a code emailed to the account's address (`/forgot-password`; [ADR 0014](decisions/0014-password-reset-and-email-change.md)). Deletion anonymizes it ([ADR 0012](decisions/0012-account-deletion-by-anonymization.md)): email, name, password, Google link, pending sign-up code, sessions, commission notes, and the message threads on their commissions are removed; the commission and payment records stay as "Deleted user" for the shop's accounts. Not removed: status-change reasons the client typed (the history is append-only), Stripe's own copy of the email on payments, and database backups until they expire. Deletion is refused while a paid commission is in progress.

**The admin screens** (`/admin`, milestone 9) show the owner each commission's client name and email, alongside the commission. The monthly report and its CSV contain only totals: no names, emails, or commission details.

## 2. Emailed codes (`email_verifications`)

- A 6-digit code is emailed to confirm an address: for sign-up, a password reset, or an email change. Only a hash of it is stored, with the email, its purpose, an attempt count, and a 15-minute expiry. An email-change code also stores which account it is for.
- A password-reset code is stored for any address typed in, but emailed only if it has an account.
- The row is deleted when the code is used, when the account is deleted, and once expired, whenever anyone is sent a new code. So an address that never became an account stays at most until the next code is issued.

## 3. Commissions (`commissions`, `commission_events`, `quotes`)

- Size, medium, number of subjects, physical or digital, rush, and a **free-text notes field**. Notes can contain anything the client types, including details about the people or pets in the piece.
- Status history: each change, who made it (client, admin, or system), and when.
- Quotes and prices.

## 3a. Files (`files`, and the R2 bucket; milestone 10, [ADR 0016](decisions/0016-commission-files-on-r2.md))

- **Reference photos** a client uploads to their commission (up to 10): they may show the client, other people, or pets. Before storing, the server re-encodes each one as a JPEG of at most 2400 px **with all metadata removed** (no GPS location, camera, or time taken). The table keeps the name the file had, its size, and who uploaded it.
- **Previews** (the artist's work in progress, watermarked) and **final files** (the deliverable) uploaded by the owner.
- Stored in a **private Cloudflare R2 bucket**; read only through signed links that expire in 10 minutes. The client sees their own commission's files; final files only once it's paid in full.
- **Deleted automatically:** reference photos **90 days after the commission ends** (completed, cancelled, or refunded); previews and final files **a year after full payment** (or 90 days after a commission that ended unpaid). **Account deletion** removes the client's reference photos at once.
- Only active once R2 is configured (`R2_*` settings); the privacy policy should describe it before then (docs/setup-r2.md).

## 3b. Shipping (`shipments`, and Shippo; milestone 11, [ADR 0017](decisions/0017-us-shipping-with-shippo.md))

- **Shipping address** for a physical commission, entered by the client (or the admin), or for a shop order, entered by the client in the cart (milestone 12c, [ADR 0021](decisions/0021-shop-shipping.md)): name, street lines, city, state, ZIP. United States only. Stored as the carrier standardized it. The cart fills in the address from the client's last shipped order (read from the server, never kept in the browser).
- **Sent to Shippo:** that address (to check it and to price postage) and the package's weight and size. From milestone 11b, also to buy the label, and the tracking number to track the package.
- **The return address** (the owner's) is in the server's settings only, and printed on labels. The owner's return **email and phone** (milestone 11b) are also only in the settings; they go to Shippo and USPS with each label, as USPS requires, and aren't printed on it.
- **Labels and tracking** (`shipping_labels`, `tracking_events`; milestone 11b, [ADR 0018](decisions/0018-shipping-labels-and-tracking.md)): the tracking number and link, what the postage cost, and the carrier's scans (status, time, and the carrier facility's town, never the delivery address). The label PDF (which shows both addresses) isn't stored: the admin gets a fresh link from Shippo each time. Kept with the commission's or order's history, and in the client's data download (without the postage cost). Not removed on account deletion: they hold no name or street.
- **Shipping emails** (milestone 11b): the client gets an email through Resend when the package ships and when it's delivered (the tracking number and links); the owner gets one if it's returned or can't be delivered.
- **Account deletion** removes the name and street from the client's past shipments (commissions and shop orders); the city, state, and ZIP stay for records. The data download includes each commission's and each order's shipment.
- Only active once Shippo is configured (`SHIPPO_API_KEY` and the rest); the privacy policy should describe shipping addresses and Shippo before then (docs/setup-shippo.md).

## 3c. Shop catalog (`products`, `product_variants`, `product_photos`, `inventory_movements`; milestone 12a, [ADR 0019](decisions/0019-shop-catalog.md))

- **No personal data about clients.** Products, prices, stock, and photos are the owner's.
- **Product photos** are stored in Cloudflare R2 after processing removes their metadata (location, camera, time), and are public once the product is published.
- **The stock log** records which admin account changed a count, and when.

## 3d. Shop orders (`orders`, `order_items`, `order_events`, `order_refunds`; milestone 12b, [ADR 0020](decisions/0020-shop-cart-and-checkout.md))

- **The cart** is kept only in the visitor's browser (`localStorage`, key `marigold-cart-v1`): option IDs, quantities, and any request for colors or a design (milestone 14b). It's never sent anywhere until the cart page asks for prices.
- **An order** records who bought it (the account), what (names, prices, quantities as they were), the total, when it was paid, and Stripe's page and payment IDs. Refunds record the amount, the reason the admin gave, and who asked.
- **Sent to Stripe:** the client's email (`customer_email`), each item's name, price, and quantity, and the order number.
- **Emails:** an order confirmation through Resend (the items and total).
- **Account deletion:** unpaid orders end; paid orders stay as financial records under "Deleted user". The data download includes all orders.

## 3g. Customizable items (`order_items.customization`, `order_item_photos`, and the R2 bucket; milestone 14b, [ADR 0026](decisions/0026-customizable-shop-items.md))

- **The request** for colors or a design (up to 500 characters) is kept in the browser cart until checkout, then on the order item. It's in the customer's confirmation email and the owner's "New order" email (both through Resend). It's **not** sent to Stripe.
- **Photos** (up to 3 per item) are re-encoded before storage, with no location or camera metadata, and kept in the private R2 bucket (US). Only the order's client and the admin can see them, through links that expire in 10 minutes.
- **Kept** until 90 days after the order is delivered or refunded (the daily sweep deletes them), or until the account is deleted.
- **Account deletion** removes the photos and clears the requests; the order items stay as records. The data download includes each item's request (not the photos, like commission reference photos).
- Privacy policy: section 1H, plus the browser-storage, deletion, and Digital Humani lines.

## 3e. Emails waiting to be sent (`email_outbox`; milestone 13, [ADR 0023](decisions/0023-email-outbox-in-postgres.md))

- **What's kept:** each status email (commissions, shop orders, shipping) and each alert to the owner is saved before it's sent: the recipient's address, the subject and text, and the account it's for. That way an email survives an outage and is retried.
- **How long:** deleted 30 days after it was sent or given up on (a daily cleanup). Deleting an account deletes that person's emails at once, sent or not.
- **Commission emails** (milestone 13): the client is emailed through Resend when their quote is ready, their deposit arrives, work starts, the final payment is due, it's paid, and if it's canceled or refunded. The owner is emailed about new requests, revisions asked for, cancellations, and payments, with the client's name.
- Sign-up and login codes aren't kept here; they're sent at once.

## 3f. Messages (`messages`; milestone 14, [ADR 0025](decisions/0025-commission-messaging.md))

- A thread on each commission between the client and the owner: plain text up to 5,000 characters, who sent it, when, and when the other side read it. Like the notes field, a message can contain anything the client types.
- Only the commission's client and the admin can read it. The new-message email says a message is waiting and links to it; **the text isn't put in the email or sent to Resend**.
- Included in the data download. **Deleted with the account**, both sides of each thread on the client's commissions.

## 4. Payments (`payments`, `processed_webhook_events`)

- **Card details never reach the site.** Clients pay on Stripe's hosted Checkout page.
- Sent to Stripe: the client's email (`customer_email`), the amount and currency, a description such as "Deposit for commission #12", and internal IDs (payment, commission, type).
- Stored: amount, currency, status, Stripe's session, payment intent, and refund IDs, the Checkout link and its expiry, and for refunds, the reason and which admin requested it.
- Payment rows are financial records and can't be deleted while their commission exists (`ON DELETE RESTRICT`).
- **Sales tax (milestone 14d, [ADR 0028](decisions/0028-sales-tax-with-stripe-tax.md)):** Stripe's page may ask for a billing address (kept by Stripe). For shipped orders and physical commissions' balances, the name and shipping address go to a Stripe customer record; `stripe_customers` keeps its ID (one per account and mode). The tax on each payment, order, and refund is stored (`tax_cents`). Account deletion removes the row and asks Stripe to delete the customer record.

## 5. Cookies and browser storage

- **One cookie:** the sign-in session cookie. It's `HttpOnly` (scripts can't read it), `Secure`, has no `Domain` (only this host), and expires after 7 days (`SESSION_MAX_AGE_DAYS`). The session row in Postgres (`sessions`) holds the user ID, and briefly the Google sign-in state.
- No analytics, advertising, or tracking. The only thing in `localStorage` is the shop cart (milestone 12b): option IDs, quantities, and any request for colors or a design the visitor has typed (milestone 14b). It stays on the device until the cart page or checkout sends it. Nothing in `sessionStorage`.
- Fonts are bundled with the site (`@fontsource`), so no requests go to Google Fonts.
- Stripe Checkout and Google sign-in are on their own domains and set their own cookies under their own policies.

## 6. Logs and security

- Each request is logged with its method, path, status, duration, and a request ID. **No IP address or user agent.** Passwords, `authorization`, and `cookie` values are redacted, and Google's one-time code and state are kept out of logged URLs.
- IP addresses are held **in memory only**, for rate limiting sign-in and sign-up attempts, and are lost on restart.
- Render, as the host, may keep its own request logs under its own terms.
- In development only, sign-up emails (with the code) are written to the server log; production refuses this setting.

## 7. Processors

| Service | Purpose | Data it handles | Where |
| --- | --- | --- | --- |
| Render | Hosting the site and API | All traffic | US (Oregon) |
| Neon | Production database | Everything in sections 1 to 4 | AWS US West (Oregon) |
| Stripe | Payments for commissions and shop orders | Email, amounts, shop items (names, prices, quantities), card details (entered on Stripe's page) | Stripe's infrastructure |
| Google | "Continue with Google" | That the person is signing in to this app | Google's infrastructure |
| Resend | Account, commission, shipping, and order emails (once configured) | Email address and the code; for commissions, the status, amounts, and a link; for shipping, the tracking number and links; for orders, the items and total | Resend's infrastructure |
| Cloudflare R2 | Storing commission files and shop photos | Reference photos (metadata removed), previews, final files, product photos (metadata removed) | Cloudflare, Eastern North America (location hint ENAM) |
| Shippo | Shipping physical commissions and shop orders (once configured) | The shipping address, the package's weight and size, the label, and its tracking | Shippo's infrastructure (a US company) |
| USPS | Delivering physical commissions and shop orders (labels bought through Shippo) | The shipping address, and the sender's name, address, email, and phone | United States |
| Digital Humani | Requesting trees for fully paid commissions and delivered shop orders (once configured) | **No personal data:** a reference like `commission-12` or `order-12` (12d) and a number of trees | Digital Humani's infrastructure (Canada) |

All the site's own data is stored in the United States.

## 8. Not built yet (update this file when they are)

