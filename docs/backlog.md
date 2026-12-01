# Backlog

Work that is out of scope for the current build session (milestones 0 to 12d). The shop opens when the owner works through [the opening checklist](shop-opening-checklist.md). Each item links back to the relevant section of [proposal.md](proposal.md).

## Deferred features

- **Messaging, later** (ADR 0025, built in milestone 14): attachments in messages; loading messages older than the latest 100 on the page (the data download has them all); a "seen" mark; live updates instead of refreshing every 30 seconds.
- **Email notifications** (6.7): commission emails (milestone 13, [ADR 0023](decisions/0023-email-outbox-in-postgres.md)), reminders (13b), and new-message emails (14) are built. Still to come: the donation amount in order confirmations.
- **Email follow-ups** (ADR 0023): an admin page listing emails that failed.
- **Background jobs**: no longer BullMQ on Redis (production has no Redis; ADR 0023). Emails use the Postgres outbox, and the scheduled sweeps stay timers in the web server.
- **Slots and waitlist** (6.6): a maximum number of active commissions per period, with automatic promotion from the waitlist.
- **Shipping, later** (7, ADRs 0017 and 0018): insurance for originals, signature on delivery, a saved address book (the cart fills in the last order's address since 12c), international shipping.
- **Label follow-ups** (ADR 0018):
  - Show what labels cost against what clients paid for shipping in the monthly report (the studio covers any difference).
  - Let the owner correct the package after the final payment (today the label can be bought from Shippo's dashboard instead).
  - A 4×6 label option for a label printer (`LABEL_FILE_TYPE` in `adapters/shippo.ts`).
  - Ask Shippo's sales team to sign webhooks (HMAC), then check the signature too.
- **Shop, 12d follow-ups** (ADR 0022):
  - Tell customers their order's trees (the proposal's "confirmation shows the donation"): on the order page or in the delivered email, once the owner writes the wording.
  - A reminder for orders still not delivered after a few weeks (they fund no trees until marked delivered).
- **Shop, 12c follow-ups** (ADR 0021):
  - Packing several large items in more than one box (today an order goes in its largest packing type, up to USPS's 70 lb).
  - Partial pickups (an order with a pickup-only piece is all collected locally today).
  - Local pickup: the owner offers none for now (2026-11-30). The pickup line is a neutral draft ("I'll email you to arrange a time and place"); add the area if pickup is ever offered.
  - Shop shipping costs against labels in the monthly report (with the label follow-up above).
- **Shop, 12b follow-ups** (ADR 0020):
  - **Delayed payments:** Stripe's page offers Link's bank and Klarna options. Turn them off in the Stripe Dashboard (Settings → Payment methods → Link), or handle `checkout.session.async_payment_succeeded` and `..._failed` for orders and commissions.
  - Guest checkout (email only), a cart saved with the account (shared across devices), and partial refunds (single items).
- **Shop, 14b follow-ups** (ADR 0026):
  - A photo before checkout (today customers add photos on the order page after paying).
  - Photos in the data download (today it has each item's request, like commission reference photos aren't included either).
  - Messages on shop orders, for questions about a custom piece (today by email).
- **Stripe Tax** (milestone 14d, owner's decision 2026-11-30): tax added at checkout from the customer's address, recorded apart from income, refunds, and the tree amount. Going live ([docs/going-live.md](going-live.md)) comes after it.
- **Going live, later:** an admin page for the business values (deposit, revisions, packaging fee) instead of Render settings; removing `calculateQuote` and the seeded prices if the owner never wants automatic estimates (the rules still list the request form's options).
- **Shop, later:** search in the shop; low-stock alerts on the admin page; drag-and-drop photo ordering.
- **Header on phones:** with Shop added, the logged-in admin's menu wraps "Log out" onto a second line at 390 px. Visitors see fewer links. Consider a menu button on small screens.
- **Admin dashboard UI and analytics** (6.8): revenue by month, turnaround time, popular styles, best sellers.

## Ideas and notes

- **Scheduled retry for pending trees:** today they're retried after the next payment and at startup. Move it to the background jobs when those exist.
- **Scheduled cleanup of expired codes:** since milestone 8d expired `email_verifications` rows are deleted whenever a new code is issued; move it to the background jobs when those exist, so an unused address can't linger in a quiet week.
- **Digital Humani production** goes with live Stripe: production key, `DIGITALHUMANI_ENVIRONMENT=production`, and lifting the config check (docs/setup-digital-humani.md).

- **Owner decisions for later milestones (2026-11-22):**
  - **Shipping:** physical work ships within the US only; digital work is sold worldwide. Mixed media is delivered as files (2026-11-25).
  - **Donations:** 25% of each commission's full price, as trees through Digital Humani (One Tree Planted project), requested automatically once a commission is fully paid; built in milestone 8 (ADR 0013).
- **Artwork alt text:** the published pieces use their title as alt text, which tells a screen-reader user little (more so now that titles are names such as *Mrinalini*). Ask the owner for a one-line description of each. The owner's titles are in since 2026-11-29.

- **Make `REDIS_URL` required** only if a feature ever depends on Redis. Background work uses Postgres instead (ADR 0023).
- **Shared rate-limit store**: login and registration counters are in memory, per instance, and reset on restart. Move them to Redis if the API ever runs on more than one instance.
- **"Log out everywhere"**: `authRepository.deleteSessionsForUser` already revokes a user's sessions by matching the JSON `userId` (used when Google takes over an unverified account). If it becomes frequent, add an indexed `user_id` column to `sessions`.
- **Connect Google from account settings**: let a logged-in user link Google deliberately (today linking happens by matching verified email at sign-in).
- **Real backups before real customers use the site**: Neon Free keeps only 6 hours of restore history and 1 GB of storage. Move to a paid Neon or Render Postgres plan; only `DATABASE_URL` changes. On a paid Render web instance, also move `migrate:up && seed` to `preDeployCommand`.
- **Browser tests in CI:** milestone 5b was checked in headless Chrome by hand (Playwright driving the real site: morph, Escape close, 3D, register → commission). Add Playwright to CI so the shared-layout exit and the 3D scene, which jsdom can't run, are tested on every PR.
- **Trim the main bundle** (about 168 KB gzipped): Motion's `LazyMotion` with `m` components loads only the features in use. `layoutId` needs the `domMax` feature set, so measure before and after.
- **Client dashboard** (quote acceptance): the account page (milestone 7c) lists a client's commissions, with unread messages marked since milestone 14; accepting a quote isn't a separate step (paying the deposit accepts it).
- **Migration-tool audit** (found in milestone 6): `npm audit` reports 3 moderate advisories in the server's production dependencies, all through `node-pg-migrate` 9.0.0 → `glob` 13.x (GHSA-3g3m-2fjr-6pw4) → `minimatch` 10.x (GHSA-g3hv-75wg-m249). They only run during `migrate:up`, on our own fixed file patterns, never on visitor input. Patched `glob` 14 / `minimatch` 11 exist, but `node-pg-migrate` pins `glob ~13.0.0`, and npm's suggested fix is a downgrade to `node-pg-migrate` 7, so neither was applied. Re-check when `node-pg-migrate` releases an update; an npm `overrides` entry is the fallback if it doesn't.
- **Health check for Redis** once Redis is used.
- **Replace placeholder prices** before taking real orders: `server/src/db/seeds/pricing.placeholder.js` holds placeholder prices; deactivate those rules and insert real ones. (The **50% deposit** and **two revisions** are now the owner's own values, stated in the terms of service, 2026-11-24; `DEPOSIT_PERCENT=50` and `COMMISSION_REVISION_LIMIT=2` stay as they are.)
- **Revise a sent quote:** quotes expire after 14 days since milestone 13b (ADR 0024), which closes the request. A way to send an updated quote instead (supersede and re-send) is still to come.
- **Google brand verification** (shows "Marigold & Ink" and the logo on Google's sign-in screen): add the logo and the terms link `https://noboni.art/terms` on Branding, then Verification Center → Verify branding → Publish branding (docs/setup-google-and-email.md).
- **Admin pricing management**: endpoints to list, create, and deactivate pricing rules, so prices change without a migration.
- **Rush fee shape**: `pricing_rules` stores a flat `amount_cents`. If the owner wants rush as a percentage, add a column and a branch in `pricing.engine.ts`.
- **Re-quote after sending**: a sent quote can't change. If the price must change after sending, add a "revise quote" flow (supersede the sent quote, and move the commission back to inquiry or keep it quoted, as the owner decides).
- **Sales tax on the final payment**: shipping is added since milestone 11a; decide on sales tax (Stripe Tax or a fixed rule) with the owner.
- **Bundle:** the shipping section adds about 4.5 KB (gzipped) to the main bundle (3.4 KB in 11a, 1.2 KB in 11b), since the commission page isn't split out. Fold into "Trim the main bundle".
- **Refunds after the final payment** (milestone 7 decision): they move money only. If a commission refunded in full after delivery should end as `refunded`, add those transitions to the state machine.
- **Delayed payment methods** (bank debits, etc.): Checkout is cards-only so `checkout.session.completed` means paid. Others need the `checkout.session.async_payment_succeeded` / `_failed` events.
- **Publish the Google sign-in app** once the contact email is in: Google Cloud → OAuth consent screen → app name, support email, homepage `https://noboni.art`, privacy policy `https://noboni.art/privacy`, authorized domain `noboni.art` (verified in Google Search Console with a TXT record at Porkbun), then **Publish app**.
- **Quote commission #2 on the live site** (owner, 2026-11-24): a test request waiting at `inquiry`. With milestone 9 deployed: Admin → Commissions → #2 → Generate quote → Send.
- **Keep the privacy policy current** (`client/src/content/privacy.md`, with `docs/privacy-data-inventory.md`) as features are added (reference uploads, shipping addresses, and messages are covered).
- **Admin screens still to come:** artworks (today `content/artworks.json` or the API), pricing rules, and users.
- **Payment dates in the report** (ADR 0015): payments are dated by when Checkout started. Add a `succeeded_at` column if a payment ever lands in the wrong month.
- **Two paid sessions for one stage** can't both be recorded (ADR 0011): the second event would keep failing and retrying. Practically impossible with page reuse and expiry on cancel; if it ever happens, refund it automatically like a late payment.
- **Adjustment note visibility**: clients currently see the quote's `adjustmentNote`. Decide whether it is client-facing ("returning client discount") or internal-only.
- **Donation adjustment history** (milestone 8): partial refunds need an auditable adjustment record; design it with the refund-after-payout rule.
- **Artwork uploads** (gallery): an upload flow that produces processed images like `npm run media` does, perhaps reusing milestone 10's R2 storage. Until then, `POST /admin/artworks` can only use a processed image that no content entry claims. See ADR 0007.
- **Revisit the content source of truth** when the admin UI exists: probably make the database the source after a final import from `content/artworks.json` (ADR 0007, "option B").
- **Move `media/` to object storage** if the gallery grows past a few hundred images. Keep the `/media/...` URLs.
- **Owner content to fill in:** the 30 "to fill in" drafts in `content/artworks.json`, written alt text for the published pieces (currently "title, medium"), years, the About bio and both photo descriptions (`content/about.json`), the site text in `client/src/content/copy.ts` (typewriter lines, main button, charity line), and the *Floral* image (a digital flower; not in `media-source` yet).
- **Stream large uploads** (ADR 0016): uploads are held in memory while processed (up to about 100 MB for a final file). If big files become common, stream them to R2 instead.
- **Orphan sweep for stored files**: list the bucket now and then and remove objects with no `files` row (left behind only if storage fails mid-deletion).
- **HEIC from a computer**: iPhones send JPEG automatically, but a `.heic` file chosen on a Mac is refused. Converting HEIC on the server needs a libvips build with HEVC support.

