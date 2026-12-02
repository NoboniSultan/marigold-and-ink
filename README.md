<p align="center">
  <img src="docs/assets/marigold-ink-logo.png" alt="Marigold & Ink logo" width="180" />
</p>

# Marigold & Ink

Marigold & Ink is a full-stack platform for selling handmade art: custom portrait commissions (digital, physical, and mixed-media) and a shop of ready-made pieces. The backend carries the weight. It moves every commission through an explicit state machine with a full audit trail, keeps each quote's price and deposit split on the server, takes two-stage Stripe payments through webhooks that are safe to receive more than once, and keeps a transparent donation ledger.

**Giving model:** 25% of the item price of every order is donated to charity. Shipping and tax are excluded from the donation base. Each donation is recorded against the charity that was active when the payment succeeded, and it is adjusted or reversed if the order is refunded.

> Status: early development. See the feature list and [roadmap](#roadmap).

## Features

| Feature | Status |
| --- | --- |
| Project scaffold, docs, ADRs | Built |
| Server foundation (config, logging, errors, health check) | Built |
| Database schema and migrations | Built |
| Authentication and roles (sessions, ownership, rate limiting, CSRF) | Built |
| CI (GitHub Actions) and deployment (API on Render, Postgres on Neon) | Built, live |
| Commission requests and state machine (audit trail, actor permissions, revision limit) | Built |
| Quotes: the owner writes each commission's price (the request form's options come from the seeded list) | Built (14c) |
| Public gallery API (search, filters, admin CRUD), image pipeline, About content | Built |
| Website: Home (typewriter, 3D sketchbook), Gallery (grid), About, login, commission form | Built, with **placeholder copy** |
| Accounts: email sign-up verified by a 6-digit code, "Continue with Google" | Built; email sending and Google need [setup](docs/setup-google-and-email.md) |
| Stripe deposit and final payments, webhooks, refunds, commission page with "Pay" | Built; test mode until [going live](docs/going-live.md) ([setup](docs/setup-stripe.md)) |
| Account page: details, own commissions, name, password, and email changes, data download, account deletion; forgot-password reset | Built |
| Giving: 25% of every fully paid commission plants trees through Digital Humani; Giving page with a growing tree; refunds never give back tree money | Built (sandbox); needs [setup](docs/setup-digital-humani.md) |
| Admin screens: commissions (quote, status, refunds), giving (mark tree invoices paid in batches), monthly report with CSV | Built ([ADR 0015](docs/decisions/0015-admin-screens-and-monthly-report.md)) |
| Files: reference photos (metadata stripped), watermarked previews, final-file downloads; private R2 storage with signed links and automatic deletion | Built; needs [setup](docs/setup-r2.md) ([ADR 0016](docs/decisions/0016-commission-files-on-r2.md)) |
| Shipping (US, physical work): checked address, live USPS prices the client chooses from, shipping plus the owner's packaging fee added to the final payment | Built (11a); needs [setup](docs/setup-shippo.md) ([ADR 0017](docs/decisions/0017-us-shipping-with-shippo.md)) |
| Labels and tracking: buy, print, and void USPS labels from the admin page; tracking by webhook and a daily check moves the commission to shipped and delivered; shipped, delivered, and delivery-problem emails | Built (11b); needs the [webhook and label settings](docs/setup-shippo.md) ([ADR 0018](docs/decisions/0018-shipping-labels-and-tracking.md)) |
| Shop catalog: products in four categories with options (own price and stock), photos, a logged stock history, admin pages, and the public `/shop` | Built (12a); visible only to the admin until `SHOP_OPEN=true` (see the [opening checklist](docs/shop-opening-checklist.md)) ([ADR 0019](docs/decisions/0019-shop-catalog.md)); cart and checkout in 12b |
| Shop cart and checkout: a cart in the browser, checkout that holds stock under row locks (no piece sells twice), 30-minute Stripe page, orders with history, full refunds with optional restocking, order emails, shop columns in the monthly report | Built (12b); shop still admin-only ([ADR 0020](docs/decisions/0020-shop-cart-and-checkout.md)); order email wording is a placeholder |
| Trees for shop orders: 25% of a delivered order's items plants trees through Digital Humani; refunds after delivery keep the tree money; the shop opens only with payments and shipping configured ([opening checklist](docs/shop-opening-checklist.md)) | Built (12d) ([ADR 0022](docs/decisions/0022-trees-for-shop-orders.md)); the shop stays closed until the owner works through the checklist |
| Shop shipping: the owner's packing types, a packed weight per option, live USPS prices for the whole order in the cart (plus the packaging fee once per order), local pickup for pickup-only pieces, labels, tracking, and shipped/delivered emails for orders | Built (12c); packing types and weights are entered by the owner ([ADR 0021](docs/decisions/0021-shop-shipping.md)); pickup wording is a placeholder |
| Commission emails: the client hears about their quote, deposit, the work starting, the final payment, being paid, cancellations, and refunds; the owner about new requests, revisions, cancellations, and payments. All site emails go through an outbox in Postgres, retried until they're sent | Built (13) ([ADR 0023](docs/decisions/0023-email-outbox-in-postgres.md)), with the owner's wording |
| Quote expiry and reminders: quotes are payable for 14 days (the terms), with a reminder 3 days before; an expired quote closes the request; final-payment reminders after 7 and 14 days | Built (13b) ([ADR 0024](docs/decisions/0024-quote-expiry-and-reminders.md)) |
| Messaging: a thread on each commission between the client and the owner; unread badges; an email for new messages (without their text), sent once until the thread is read; read-only once a request is canceled or refunded | Built (14) ([ADR 0025](docs/decisions/0025-commission-messaging.md)) |
| Sales tax through Stripe Tax: added on top at checkout from the customer's address (shipped orders taxed where they go, through a Stripe customer record), kept beside every amount, refunded in proportion, and shown on its own in pages, emails, and the report | Built (14d) ([ADR 0028](docs/decisions/0028-sales-tax-with-stripe-tax.md)); `STRIPE_TAX=on` once set up ([guide](docs/setup-stripe.md)) |
| Going live: `PAYMENTS_MODE` (test or live) with every key checked against it, other-mode webhooks ignored, payments, orders, and donations marked test or live (reports and tree totals count only the current mode), and quotes at the owner's own price | Built (14c) ([ADR 0027](docs/decisions/0027-going-live.md)); switch with [Going live](docs/going-live.md) after 14d |
| Customizable shop items: a request for colors or a design at checkout, up to 3 photos per item on the order page (metadata removed, deleted 90 days after delivery), and a "New order" email to the owner; the shop's wording, terms, and privacy sections | Built (14b) ([ADR 0026](docs/decisions/0026-customizable-shop-items.md)) |
| A "Demo mode" banner on every page while payments are in test mode: nothing is charged, use Stripe's test card; gone once payments are live | Built (14e) |
| Slots and waitlist, analytics | Later (see backlog) |

## Tech stack

| Area | Choice |
| --- | --- |
| Runtime | Node.js 26 LTS (ES modules); TypeScript run directly by Node (type stripping), checked by `tsc` |
| Images | Sharp, run locally by `npm run media` (WebP, metadata stripped) |
| API | Express 5 |
| Database | PostgreSQL 17 with the `pg` driver and raw parameterized SQL |
| Migrations | node-pg-migrate with plain `.sql` files |
| Validation | zod |
| Auth | Server sessions in Postgres (express-session + connect-pg-simple), httpOnly cookie |
| Security | helmet, cors allow-list, express-rate-limit, bcrypt, openid-client (Google OIDC) |
| Logging | pino with a request ID on every line |
| Cache / queue | Redis (BullMQ later) |
| Payments | Stripe Checkout and webhooks (`PAYMENTS_MODE`: test, or live in production) |
| Tests | Vitest and Supertest against a separate test database |
| Lint / format | ESLint and Prettier |
| Frontend | React 19, Vite, React Router, TanStack Query, CSS Modules, Motion, React Three Fiber (TypeScript) |
| Local infra | Docker Compose |
| CI | GitHub Actions |
| Hosting | API on Render (Blueprint in `render.yaml`); Postgres on Neon |

## Architecture

The backend is organized by feature module. Each module has strict layers: routes, then controller, then service, then repository. Third-party SDKs are wrapped in adapters. Pure domain logic (state machine, pricing, donation calculation) has no database or HTTP access, so it is unit tested directly.

See [docs/architecture.md](docs/architecture.md) for the layer diagram, request flow, and module map, and [docs/data-model.md](docs/data-model.md) for the database schema (ER diagram plus every constraint and index explained).

The database enforces the money rules as a backstop to the application. For example: deposit plus balance must equal the quoted total, a commission can be paid at most once per stage, each payment produces at most one donation, there is one active charity at a time, and the commission history is append-only.

## Folder structure

```
.github/          CI workflow and pull request template
docs/             proposal, architecture, data model, state machine, ADRs, backlog, TypeScript guide
content/          artworks.json and about.json: the owner-edited gallery and About content
media/            processed WebP images + manifest.json (written by npm run media; committed)
media-source/     original photos (gitignored; only on the owner's machine)
shared/types/     API types shared by the server and the client (type-only)
server/scripts/   npm run media (image pipeline)
server/src/       Express API
  config/         validated environment config
  db/             pg pool, transaction helper, migrations, seeds
  middleware/     auth, validation, rate limiting, request ID, error handling
  errors/         AppError and its subclasses
  lib/            logger, money helpers, pagination
  adapters/       wrappers around outside services (email via Resend, Google sign-in)
  modules/        one folder per feature: routes, controller, service, repository, validation
server/tests/     test setup, factories, fixtures
client/src/       React site (TypeScript)
  api/            the only place fetch() is called; TanStack Query hooks
  auth/           AuthContext, RequireAuth
  components/     Header, Footer, Layout, ArtworkImage, forms
  content/        copy.ts: site text the owner writes (placeholders for now)
  features/       home (hero, sketchbook section), sketchbook (the 3D book), gallery (grid, overlay), about
  hooks/          useTypewriter, useMediaQuery, useScrollLock
  pages/          one component per route
  styles/         tokens.css (palette, type, motion), global.css
```

## Local setup

**Prerequisites:** Node.js 26 (`nvm use` reads `.nvmrc`), Docker Desktop, Git.

```bash
git clone https://github.com/NoboniSultan/marigold-and-ink.git
cd marigold-and-ink
nvm use

# 1. Environment: copy the example, then set AUTH_SECRET and the admin account
cp .env.example .env
openssl rand -base64 48        # paste the output after AUTH_SECRET= in .env
                               # set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters)

# 2. Infrastructure: dev Postgres (port 5434), test Postgres (5433), Redis (6379)
docker compose up -d --wait

# 3. Server
cd server
npm install
npm run migrate:up             # create the schema in the dev database
npm run seed                   # admin account, placeholder prices if none exist, gallery content
npm run dev                    # http://localhost:3000/api/v1/health

# 4. Website (second terminal)
cd client
npm install
npm run dev                    # http://localhost:5173 (proxies /api and /media to :3000)
```

The site and API share one origin in both development (Vite's proxy) and production (Express serves `client/dist`), so the session cookie works without CORS. `CORS_ORIGINS` in `.env` must include `http://localhost:5173` for logins and forms to pass the CSRF check. Vite uses `strictPort`: if another app already uses 5173, stop it or run `npx vite --port 5174` and add that origin to `CORS_ORIGINS`.

**Signing up locally:** sign-up emails a 6-digit code. In development no email is sent: the code is printed in the server terminal (`email (log transport, development only)`). To try Google sign-in locally, follow the [setup guide](docs/setup-google-and-email.md) and set `PUBLIC_URL=http://localhost:5173`.

### Site text and design

- Text the owner writes lives in [`client/src/content/copy.ts`](client/src/content/copy.ts): the typewriter lines, the main button, the footer's charity line, and the Giving page. Everything starting with `PLACEHOLDER` is waiting for real copy.
- The privacy policy is [`client/src/content/privacy.md`](client/src/content/privacy.md) and the terms of service [`client/src/content/terms.md`](client/src/content/terms.md), plain Markdown (headings, paragraphs, `- ` lists, `**bold**`, `` `code` ``, and links to `https://…` or a site path like `/giving`). Change its "Last Updated" date with any edit, and keep it in step with [docs/privacy-data-inventory.md](docs/privacy-data-inventory.md).
- The palette, fonts, spacing, and motion timing are CSS variables in [`client/src/styles/tokens.css`](client/src/styles/tokens.css).
- Every animation, with its reduced-motion fallback, is described in [docs/motion.md](docs/motion.md).

### Database migrations

Migrations are plain SQL files in `server/src/db/migrations/`. Each has an `-- Up Migration` and a `-- Down Migration` section. The schema is documented in [docs/data-model.md](docs/data-model.md).

```bash
npm run migrate:up                     # apply all pending migrations
npm run migrate:down                   # revert the most recent one
npm run migrate:down -- all            # revert everything
npm run migrate:create -- add-thing    # new timestamped .sql file to fill in
```

The test database is migrated automatically before every test run. Run one server test suite at a time: every test empties the shared test database first, so two runs at once (say, a watch session and a full run) wipe each other's data and fail at random. Within one run, test files already run one after another.

The server validates its environment at startup. If a variable is missing or invalid, it lists every problem and exits instead of starting half-configured.

The dev database uses host port **5434**, not the default 5432, so it does not clash with a Postgres already installed on your machine (Postgres.app, Homebrew).

`npm run seed` is idempotent: it creates the admin, or promotes an existing account with that email, and never overwrites an existing password. It also syncs `content/artworks.json` into the database (see below).

## Adding and editing artwork

Originals stay on your machine; only processed images and the text are committed.

1. Copy photos into `media-source/artworks/` (or `media-source/about/` for the About photo). JPEG, PNG, WebP, and HEIC all work; HEIC needs macOS.
2. From `server/`, run `npm run media`. It writes two WebP sizes per photo to `media/` (600px thumbnail, 2000px large), removes all photo metadata (including GPS location), and skips photos that haven't changed. Each new photo gets an entry in `content/artworks.json` with `"published": false` and `"to fill in"` placeholders.
3. Edit `content/artworks.json`: set `title`, `slug` (the URL), `category`, `medium`, and optionally `year`, `credit`, `description`, `altText`, and `tags`. Set `"published": true` when it's ready. The order of entries is the gallery order, except that black-and-white pieces always come first: `npm run media` measures each photo, and an entry can override the result with `"monochrome": true` or `false` (for example, an ink drawing photographed on a wooden table). Every published piece is in the grid; `"sketchbook": false` leaves one out of the 3D sketchbook on Home.
4. Run `npm run seed` to check it locally, then commit `media/` and `content/` and open a PR.

The seed refuses to run, and the deploy with it, if anything doesn't add up: a photo without an entry, an entry without a photo, a published entry still saying "to fill in", or a duplicate slug. It prints every problem at once. CI runs the same checks.

Editing an entry in the file always wins on the next deploy. Edits made through the admin API stay until you change that artwork in the file. To remove an artwork, delete its photo from `media-source/`, run `npm run media`, and delete its entry. See [ADR 0007](docs/decisions/0007-content-files-and-media-pipeline.md).

The About page reads `content/about.json`: `photo` (an image key from `media-source/about`, e.g. `artist-with-flowers`), `photoAlt`, `bio` paragraphs, and an optional `closingPhoto` + `closingPhotoAlt` shown at the bottom of the page. Lines starting with `PLACEHOLDER:` are still to be written.

## Running tests

Tests need the test database container (`docker compose up -d db-test`). They refuse to run against any database whose name does not end in `_test`.

```bash
cd server
npm test                # run once
npm run test:watch      # re-run on change
npm run test:coverage   # coverage summary in the terminal; HTML report in server/coverage/index.html
npm run lint            # ESLint
npm run format:check    # Prettier
npm run typecheck       # TypeScript (tsc, no output files)

cd ../client
npm test                # Vitest + Testing Library (page smoke tests, typewriter, sketchbook arithmetic, API client)
npm run test:coverage   # same, with coverage; HTML report in client/coverage/index.html
npm run lint && npm run typecheck && npm run build
```

Tests use small fixture content and images in `server/tests/fixtures/`, so they never depend on the real photos; one test validates the real `content/` and `media/` separately.

CI runs two jobs on every pull request:

- **Server:** lint, format check, type check, migrations, and tests with coverage, then it seeds and boots the server under plain Node as Render does, against a throwaway Postgres 17 service.
- **Client:** lint, format check, type check, tests, and a production build.

`main` is protected: changes land only through a pull request, and both checks must pass first.

## Testing Stripe webhooks locally

Stripe can't reach `localhost`, so the [Stripe CLI](https://docs.stripe.com/stripe-cli) receives webhooks and forwards them to the API:

```sh
stripe login
stripe listen \
  --events checkout.session.completed,checkout.session.expired,refund.created,refund.updated,refund.failed \
  --forward-to localhost:3000/api/v1/webhooks/stripe
```

`--events` is required by recent Stripe CLI versions; these are the five events the app handles.

Put the `whsec_…` it prints in `.env` as `STRIPE_WEBHOOK_SECRET`, along with a test `STRIPE_SECRET_KEY` (`sk_test_…`), `PAYMENT_CURRENCY`, and `PUBLIC_URL`, then pay with the test card `4242 4242 4242 4242`. [docs/setup-stripe.md](docs/setup-stripe.md) walks through a full test deposit, a replayed event (`stripe events resend evt_…`, which changes nothing), and a refund.

The automated tests never call Stripe: they pass a fake gateway (`server/tests/helpers/stripe.ts`), sign Stripe-shaped events with a test secret, and check the real adapter's requests through the SDK's fetch client.

## API overview

All routes are under `/api/v1`. Successful responses use `{ "data": ... }`; errors use `{ "error": { "code", "message", "details" } }`.

Every response carries an `X-Request-Id` header. Send your own (letters, digits, `.`, `_`, `-`, up to 128 characters) to trace a request through the logs.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | Public | App status and a database ping. Returns 200, or 503 if the database is unreachable. |
| POST | `/api/v1/auth/signup/start` | Public | Sign-up step 1: `{ email }`. Emails a 6-digit code (an existing member gets an "already have an account" email instead; the answer is the same). 202. One code a minute per address; 5 requests per hour per IP. |
| POST | `/api/v1/auth/signup/complete` | Public | Sign-up step 2: `email`, `code`, `password` (12+ chars, ≤ 72 bytes), `displayName`. Creates the verified account and logs in. A code works for 15 minutes and 5 tries. |
| GET | `/api/v1/auth/google/start` | Public | Browser navigation: starts Google sign-in (`?next=/path` to return to). |
| GET | `/api/v1/auth/google/callback` | Public | Where Google sends the visitor back; signs in and redirects to `next`, or to `/login?error=…`. |
| GET | `/api/v1/auth/providers` | Public | `{ google, emailSignup }`: which sign-in methods are switched on. |
| POST | `/api/v1/auth/password-reset/start` | Public | Forgot password, step 1: `{ email }`. Emails a 6-digit code if the address has a client account; the answer (202) is the same either way. One code a minute per address. |
| POST | `/api/v1/auth/password-reset/complete` | Public | Step 2: `email`, `code`, `newPassword`. Sets the password, signs out every session, and signs this browser in ([ADR 0014](docs/decisions/0014-password-reset-and-email-change.md)). |
| POST | `/api/v1/auth/login` | Public | Log in. Body: `email`, `password`. Rate limited: 10 failed attempts per 15 minutes per IP + email. Accounts never verified get 403 `EMAIL_NOT_VERIFIED` (only with the right password). |
| POST | `/api/v1/auth/logout` | Any | End the session (idempotent). Returns 204. |
| GET | `/api/v1/auth/session` | Public | Who is logged in: `{ data: user }` or `{ data: null }`, always 200 (the site asks on every page load). |
| GET | `/api/v1/users/me` | Logged in | The current user, plus `hasPassword` and `hasGoogle` (the account page). |
| PATCH | `/api/v1/users/me` | Logged in | Change the display name: `{ "displayName" }`. |
| POST | `/api/v1/users/me/password` | Logged in | `{ "currentPassword", "newPassword" }`. Signs out every other session. Rate-limited per user. |
| POST | `/api/v1/users/me/email` | Logged in (not admin) | Email change, step 1: `{ "newEmail", "password" }` (no password for a Google-only account). Emails a code to the new address. 202. |
| POST | `/api/v1/users/me/email/confirm` | Logged in (not admin) | Step 2: `{ "newEmail", "code" }`. Moves the account, signs out other sessions, and tells the old address. |
| GET | `/api/v1/users/me/export` | Logged in | "Download my data": the account and each commission with its history, quote, and payments, as a JSON file. |
| DELETE | `/api/v1/users/me` | Logged in (not admin) | Delete (anonymize) the account: `{ "password" }`, or `{ "confirmEmail" }` for a Google-only account. Refused while a paid commission is in progress; unpaid requests are cancelled ([ADR 0012](docs/decisions/0012-account-deletion-by-anonymization.md)). |
| GET | `/api/v1/users/:id` | Owner or admin | A user record. Clients may only read their own. |
| GET | `/api/v1/users` | Admin | Paginated list of users (`?page=1&pageSize=20`, max 100). |
| POST | `/api/v1/commissions` | Client | Request a commission: `size`, `medium`, `subjectCount`, `fulfillmentType`, `isRush`, `notes`. Starts at `inquiry`. Price fields are ignored. 422 if the size + medium isn't offered. |
| GET | `/api/v1/commissions` | Logged in | Clients see their own; admins see all. `?status=&page=&pageSize=` |
| GET | `/api/v1/commissions/:id` | Owner or admin | The commission plus `availableTransitions` for the current user. |
| POST | `/api/v1/commissions/:id/transitions` | Owner or admin | Change status: `{ toStatus, reason? }`. Rules in [docs/state-machine.md](docs/state-machine.md). |
| GET | `/api/v1/commissions/:id/events` | Owner or admin | Full status history: who, when, from → to, why. |
| POST | `/api/v1/commissions/:id/quote` | Admin | Write a draft quote at the owner's price (inquiry only): `{ amountCents, description? }`. Writing again replaces the draft. |
| POST | `/api/v1/commissions/:id/quote/send` | Admin | Send the draft: stores total, deposit, and balance on the commission and moves it to `quoted`, all in one transaction. |
| GET | `/api/v1/commissions/:id/quote` | Owner or admin | The current quote. Clients only see it once it has been sent. |
| POST | `/api/v1/commissions/:id/payments/deposit` | The commission's client | While `quoted`: returns `{ url, expiresAt, reused }`, a Stripe Checkout page for the deposit on the quote. An open page is reused (200); a new one is 201. |
| POST | `/api/v1/commissions/:id/payments/final` | The commission's client | The same for the balance, while `awaiting_final_payment`. Physical work adds the chosen shipping as a second line (409 `SHIPPING_NOT_CHOSEN` / `SHIPPING_PRICE_CHANGED`; 503 while shipping is off). |
| GET | `/api/v1/commissions/:id/payments` | Owner or admin | Deposits, final payments, and refunds, plus `meta: { paymentsEnabled, currency }`. Refund notes are admin-only. |
| POST | `/api/v1/admin/commissions/:id/refunds` | Admin | Refund a payment: `{ paymentId, amountCents?, reason }`. Without an amount, refunds everything not yet refunded. **Never refunds the tree money** of a fully paid commission (`details.withheldForTreesCents`). |
| POST | `/api/v1/webhooks/stripe` | Stripe (signed) | Stripe's events: payment completed or expired, refund created or changed. Raw body, signature checked, each event handled once. |
| GET | `/api/v1/artworks` | Public | Published artworks in gallery order. `?page=&pageSize=&category=&tag=&q=`. `q` is full-text search (`"exact phrase"`, `-exclude`), ranked by relevance. |
| GET | `/api/v1/artworks/categories` | Public | Categories with their published-artwork counts. |
| GET | `/api/v1/artworks/:slug` | Public | One published artwork. Drafts answer 404, like missing artworks. |
| GET | `/api/v1/tags` | Public | Tags used by published artworks, with counts. |
| GET | `/api/v1/about` | Public | The About page photo and bio. |
| GET | `/api/v1/commissions/:id/files` | Owner or admin | `{ data, meta }`: the commission's files with signed links (10 minutes); final files only once paid in full (admin: always). `meta.filesEnabled`, `referencesOpen`, and the limits. |
| POST | `/api/v1/commissions/:id/files/references` | Owner or admin | A reference photo as the raw body (`X-Filename` header): JPEG, PNG, or WebP, ≤ 15 MB, at most 10, until work starts. Stored re-encoded with no metadata. 201. |
| DELETE | `/api/v1/commissions/:id/files/:fileId` | Owner or admin | The client removes their reference photos until work starts; the admin removes any file. 204. |
| POST | `/api/v1/admin/commissions/:id/files/previews` | Admin | A work-in-progress image (≤ 25 MB), watermarked before it's stored. |
| POST | `/api/v1/admin/commissions/:id/files/finals` | Admin | A final file as uploaded: JPEG, PNG, PDF, or TIFF, ≤ 100 MB. |
| GET | `/api/v1/commissions/:id/shipping` | Owner or admin | `{ data, meta }`: the shipment (address, package, chosen option, label with tracking; the admin also sees postage cost and voided labels) or null; `meta.shippingEnabled`, `ships` (physical only), `addressOpen`, `choosingOpen`, `labelOpen` (admin). |
| PUT | `/api/v1/commissions/:id/shipping/address` | Owner or admin | A US address, from the deposit until the final payment. Checked by Shippo and stored standardized (422 `ADDRESS_NOT_DELIVERABLE` with the carrier's reasons). Forgets earlier prices. |
| PUT | `/api/v1/admin/commissions/:id/shipping/package` | Admin | The packed weight (oz) and size (in). Forgets earlier prices. |
| POST | `/api/v1/commissions/:id/shipping/options` | Owner or admin | While the final payment is due: live USPS options, cheapest first, each with postage, packaging fee, and total. |
| PUT | `/api/v1/commissions/:id/shipping/choice` | Owner or admin | `{ rateId }` from the latest options; the price is read from Shippo (409 `SHIPPING_OPTION_STALE` for an old one). |
| POST | `/api/v1/admin/commissions/:id/shipping/label-options` | Admin | Once paid (`ready_to_ship`): today's label prices, the client's service marked with what they paid (409 `LABEL_CLOSED` / `LABEL_EXISTS`; 503 `LABEL_SETUP_INCOMPLETE` without the return email and phone). |
| POST | `/api/v1/admin/commissions/:id/shipping/label` | Admin | `{ rateId }` from those prices: buys the label; answers like GET (409 `LABEL_OPTION_STALE`; 422 `LABEL_FAILED` with the carrier's reasons). |
| GET | `/api/v1/admin/commissions/:id/shipping/label/file` | Admin | Redirects to a fresh link to the label PDF. |
| POST | `/api/v1/admin/commissions/:id/shipping/label/void` | Admin | Voids the label in use and asks for a refund, until the carrier scans it (409 `LABEL_IN_USE`). |
| POST | `/api/v1/admin/commissions/:id/shipping/tracking/refresh` | Admin | Reads the tracking from Shippo now and applies it. |
| POST | `/api/v1/webhooks/shippo?token=…` | Shippo (secret link) | Tracking updates: only the tracking number is used; the tracking is read back from Shippo. 401 for a wrong token, 404 while switched off. |
| GET | `/api/v1/admin/commissions` | Admin | Commissions newest first, each with its `client` (`null` once deleted). `?status=`, `?page=`. |
| GET | `/api/v1/admin/commissions/:id` | Admin | `{ commission, client, money }`: details with allowed moves, the client, and paid / refunded / tree money / still refundable ([ADR 0015](docs/decisions/0015-admin-screens-and-monthly-report.md)). |
| GET | `/api/v1/admin/donations` | Admin | Tree donations (from commissions, or from shop orders with `orderId`), newest first. `?status=owed|paid|pending|reversed`, `?page=`. |
| POST | `/api/v1/admin/donations/mark-paid` | Admin | `{ donationIds, payoutDate, receiptReference }`: one invoice's donations, all or nothing; each must be owed (409 `DONATION_NOT_OWED`), and the date can't be in the future (422). |
| GET | `/api/v1/admin/reports/monthly` | Admin | One row per month (New York time) up to now: sales, refunds, net, trees ordered, donations paid, owed at month end. `?year=`. `/monthly.csv` downloads it. |
| GET | `/api/v1/giving` | Public | `{ trees }`: trees funded so far by fully paid commissions ([ADR 0013](docs/decisions/0013-giving-through-digital-humani.md)). |
| GET | `/api/v1/shop` | Public | `{ open, salesTax, testPayments }`: whether the shop is open (`SHOP_OPEN`), Stripe Tax is on, and payments are in test mode (the site's "Demo mode" banner). |
| GET | `/api/v1/shop/products` | Public once open; admin before | Published products, newest first: name, category, price range, availability, cover photo. `?category=jewelry\|cards\|stickers\|upcycled`, `?page`. 404 `SHOP_CLOSED` while closed. |
| GET | `/api/v1/shop/products/:slug` | Public once open; admin before | A product with its options (price, available; never the stock count) and photos. The admin may preview unpublished ones. |
| GET | `/media/shop/products/:id/:file` | Public | A product photo (WebP), cached forever. |
| GET / POST | `/api/v1/admin/shop/products` | Admin | All products with stock and what each still needs to be published / create a draft (`name`, `category`, optional `slug`, `description`, `materials`, `dimensions`, `oneOfAKind`). |
| GET / PATCH / DELETE | `/api/v1/admin/shop/products/:id` | Admin | One product / edit (also `packingTypeId`, `pickupOnly`, and `published`: 422 `PRODUCT_INCOMPLETE` until it has an option, a photo, alt text, and (unless pickup-only) a packing type and a weight on every option) / delete with its options, photos, and stored files. |
| POST | `/api/v1/admin/shop/products/:id/variants` | Admin | Add an option: `name`, `priceCents`, optional `weightOz` (packed), starting `stock` (logged as a restock). 422 `ONE_OF_A_KIND` for a second option or a stock above 1 on a one-of-a-kind piece. |
| PATCH / DELETE | `/api/v1/admin/shop/variants/:variantId` | Admin | Rename, reprice, or reweigh / delete an option. |
| GET / POST | `/api/v1/admin/shop/packing-types` | Admin | The owner's mailers and boxes / add one (`name`, inside `lengthIn`, `widthIn`, `heightIn`, empty `weightOz`). 409 `PACKING_TYPE_NAME_TAKEN`. |
| PUT / DELETE | `/api/v1/admin/shop/packing-types/:packingTypeId` | Admin | Edit / delete one. 409 `PACKING_TYPE_IN_USE` while a product uses it. |
| PUT | `/api/v1/admin/shop/variants/:variantId/stock` | Admin | `{ stock, reason: restock\|adjustment, note? }`: the new count, logged. `GET .../movements` lists the log. |
| POST | `/api/v1/admin/shop/products/:id/photos` | Admin | Upload a photo (the body is the file; JPEG, PNG, or WebP up to 20 MB; at most 10). Stored as two WebP sizes with no metadata. |
| PATCH / DELETE | `/api/v1/admin/shop/photos/:photoId` | Admin | Set `altText` / delete a photo and its files. `PUT .../products/:id/photo-order` `{ photoIds }` reorders (the first is the cover). |
| POST | `/api/v1/cart/preview` | Public once the shop is open; admin before | `{ items: [{ variantId, quantity }] }` → each line priced with current prices and stock, what's gone, the subtotal, and whether it can be checked out. |
| POST | `/api/v1/cart/shipping-options` | Logged in | `{ items, address }` → the address as the carrier standardized it and the USPS options for the packed order, each with postage plus the packaging fee. 422 `CART_NOT_SHIPPABLE` / `ORDER_IS_PICKUP`. |
| GET | `/api/v1/orders/address` | Logged in | The address of the client's last shipped order (to fill in the cart), or `null`. |
| POST | `/api/v1/orders` | Logged in | Checkout: `{ items, shipping? }` (each item: `variantId`, `quantity`, and an optional `customization` up to 500 characters, only on a customizable product: 422 `CUSTOMIZATION_NOT_ALLOWED`; shipping: `address`, `serviceToken`, `expectedCents`, required unless the order is a pickup). Prices the shipping again, holds the items, and opens a 30-minute Stripe page with a shipping line; `{ orderId, url }`. 409 `OUT_OF_STOCK` with what's left; 422 `SHIPPING_REQUIRED`; 409 `SHIPPING_OPTION_STALE` or `SHIPPING_PRICE_CHANGED` with the current options. Ends the client's earlier unpaid order first. |
| GET | `/api/v1/orders`, `/api/v1/orders/:id` | Logged in (own orders; admin any) | The client's orders / one order, with its Stripe page while unpaid, and its shipping and tracking (or that it's a pickup). |
| GET | `/api/v1/orders/:id/photos` | Logged in (own order; admin any) | The customer's photos for customizable items (signed links, 10 minutes), and whether they can be changed now (`meta.open`: paid, not yet sent). |
| POST | `/api/v1/orders/:id/items/:itemId/photos` | Logged in (own order; admin any) | Adds a photo (the image as the body, name in `X-Filename`; JPEG, PNG, or WebP up to 15 MB, re-encoded without metadata). 422 `ITEM_NOT_CUSTOMIZABLE` or `PHOTO_LIMIT` (3 per item); 409 `PHOTOS_CLOSED`; 503 without storage. |
| DELETE | `/api/v1/orders/:id/photos/:photoId` | Logged in (own photo while open; admin any) | Removes a photo. 409 `PHOTOS_CLOSED` for the client once the order is sent. |
| GET | `/api/v1/admin/orders`, `/api/v1/admin/orders/:id` | Admin | Every order (`?status`), with the client / one order with its history and refunds. |
| POST | `/api/v1/admin/orders/:id/refund` | Admin | `{ reason, restock }`: refunds a paid, shipped, or delivered order in full (items and shipping), less its tree money once delivered (`refundableCents` on the admin order); items go back on sale once it succeeds if `restock`. 422 `ORDER_NOT_REFUNDABLE`. |
| POST | `/api/v1/admin/orders/:id/status` | Admin | `{ toStatus: shipped\|delivered }`: mark shipped or delivered by hand, or a pickup as picked up (`delivered`). Delivering records the order's trees. 409 `ORDER_INVALID_TRANSITION`. |
| POST | `/api/v1/admin/orders/:id/shipping/label-options`, `.../shipping/label`, `.../shipping/label/void`, `.../shipping/tracking/refresh`; GET `.../shipping/label/file` | Admin | An order's label, as for commissions: today's postage / buy (`{ rateId }`) / void / check tracking now / print (redirects to Shippo's PDF). |
| GET | `/api/v1/admin/artworks` | Admin | All artworks, including drafts. `?status=all\|published\|draft` plus the public filters. |
| GET | `/api/v1/admin/artworks/:id` | Admin | One artwork with admin fields (`isPublished`, `contentManaged`, ...). |
| POST | `/api/v1/admin/artworks` | Admin | Create from a processed image: `imageKey`, `slug`, `title`, `category`, optional fields, `tags` (names). |
| PATCH | `/api/v1/admin/artworks/:id` | Admin | Edit any field; `tags` replaces the list. Publishing requires alt text. |
| DELETE | `/api/v1/admin/artworks/:id` | Admin | Delete. 409 for artworks owned by `content/artworks.json`. |
| GET / POST | `/api/v1/admin/tags` | Admin | List all tags with counts / create (`name`, optional `slug`). |
| PATCH / DELETE | `/api/v1/admin/tags/:id` | Admin | Rename / delete a tag. |
| GET | `/api/v1/pricing/options` | Public | What the commission form may offer: priced size + medium pairs, fulfillment types, extra subjects, rush. No prices. |

Images are served from `/media/artworks/...` and `/media/about/...` (paths come from the API), cached by browsers for a year.

**Commissions:** every status change goes through the state machine and is written together with an audit event in one transaction, with the commission row locked against concurrent changes. Who may make which change is documented in [docs/state-machine.md](docs/state-machine.md).

**Pricing:** the owner writes each commission's price on the admin page (`POST /commissions/:id/quote`, [ADR 0027](docs/decisions/0027-going-live.md)); the seeded `pricing_rules` only list the request form's options. The deposit is `DEPOSIT_PERCENT` of the total (50%, confirmed by the owner), rounded half up to the cent; the balance is the exact remainder.

Two revisions are included in a commission (`COMMISSION_REVISION_LIMIT=2`), and every shipment adds a $4 packaging fee (`PACKAGING_FEE_CENTS=400`), both confirmed by the owner.

**Auth model:** server-side sessions stored in Postgres. The browser holds only a signed session ID in an `httpOnly`, `SameSite=Lax` cookie (`Secure` with the `__Host-` prefix in production). Sessions last 7 days from the last request. State-changing requests from an `Origin` outside `CORS_ORIGINS` are rejected as CSRF. Passwords are hashed with bcrypt (cost 12). See [ADR 0004](docs/decisions/0004-server-sessions-in-postgres.md).

**Payments:** deposits and balances are paid on Stripe Checkout. `PAYMENTS_MODE` (`test` unless set) decides between test and real money, and every key must match it; live runs in production only ([ADR 0027](docs/decisions/0027-going-live.md), [Going live](docs/going-live.md)). The amount always comes from the stored quote, never from the request, and every Stripe call carries an idempotency key. Each webhook event is handled in one transaction that first records its ID, so a duplicate delivery does nothing, and a failure rolls everything back for Stripe to retry. A paid deposit moves the commission to `deposit_paid`; a paid balance moves it to `ready_to_ship` (physical, mixed media) or `delivered` (digital). A payment that arrives after the commission was cancelled is refunded automatically. With `STRIPE_TAX=on`, Stripe Tax adds sales tax on top; every amount stored stays before tax, with the tax beside it, and refunds give back their share ([ADR 0028](docs/decisions/0028-sales-tax-with-stripe-tax.md)). A refund that returns everything paid moves the commission to `refunded`; partial refunds, and refunds after the final payment, move money only. See [ADR 0011](docs/decisions/0011-stripe-payments.md) and the [setup guide](docs/setup-stripe.md).

**Accounts:** an account exists only once its owner has entered a code sent to the email (or signed in with Google, which verifies the email), so nobody can open an account with someone else's address. Google sign-in uses the OpenID Connect code flow with PKCE, state, and nonce, checks the ID token's signature and claims, and matches people by Google's permanent ID. Admin accounts can't use Google. See [ADR 0010](docs/decisions/0010-email-verification-and-google-sign-in.md) and the [setup guide](docs/setup-google-and-email.md).

Error codes used so far: `VALIDATION_ERROR` / `WEBHOOK_SIGNATURE_INVALID` (400), `INVALID_JSON` (400), `BAD_REQUEST` (any other malformed request body, usually 400), `PASSWORD_REQUIRED` (400), `UNAUTHENTICATED` / `INVALID_CREDENTIALS` (401), `FORBIDDEN` / `CSRF_ORIGIN_MISMATCH` / `EMAIL_NOT_VERIFIED` / `PASSWORD_INCORRECT` / `EMAIL_CONFIRMATION_INCORRECT` (403), `COMMISSION_TRANSITION_FORBIDDEN` / `PAYMENT_CLIENT_ONLY` (403), `NOT_FOUND` / `ROUTE_NOT_FOUND` / `USER_NOT_FOUND` / `COMMISSION_NOT_FOUND` / `QUOTE_NOT_FOUND` / `ARTWORK_NOT_FOUND` / `TAG_NOT_FOUND` / `ASSET_NOT_FOUND` / `PAYMENT_NOT_FOUND` (404), `CONFLICT` / `EMAIL_TAKEN` / `COMMISSION_INVALID_TRANSITION` / `QUOTE_NOT_ALLOWED` / `QUOTE_NOT_EDITABLE` / `SLUG_TAKEN` / `IMAGE_IN_USE` / `TAG_TAKEN` / `ARTWORK_CONTENT_MANAGED` / `PAYMENT_NOT_ALLOWED` (409), `PAYLOAD_TOO_LARGE` (413), `UNSUPPORTED_ENCODING` (415), `BUSINESS_RULE_VIOLATION` / `REVISION_LIMIT_REACHED` / `UNSUPPORTED_SIZE_MEDIUM` / `PRICING_RULE_MISSING` / `PRICING_RULE_AMBIGUOUS` / `IMAGE_NOT_FOUND` / `ALT_TEXT_REQUIRED` / `INVALID_TAG` / `CODE_INCORRECT` / `CODE_EXPIRED` / `NOTHING_TO_PAY` / `PAYMENT_NOT_REFUNDABLE` / `ALREADY_REFUNDED` / `REFUND_EXCEEDS_PAYMENT` / `NO_PASSWORD` / `ACTIVE_COMMISSIONS` / `ADMIN_ACCOUNT` (422), `RATE_LIMITED` / `CODE_RESEND_TOO_SOON` (429), `INTERNAL_ERROR` (500), `PAYMENT_PROVIDER_ERROR` (502), `SERVICE_UNAVAILABLE` / `EMAIL_SIGNUP_UNAVAILABLE` / `EMAIL_SEND_FAILED` / `PAYMENTS_UNAVAILABLE` (503).

## Deployment

**Live site and API:** https://noboni.art (the onrender.com address redirects there). Health check: [`/api/v1/health`](https://noboni.art/api/v1/health). On the free plan the service sleeps when idle, so the first request may take up to a minute.

The API runs on [Render](https://render.com), defined in [`render.yaml`](render.yaml) (a Render Blueprint). The Postgres 17 database runs on [Neon](https://neon.com)'s free plan, in the same region (Oregon). See [ADR 0005](docs/decisions/0005-hosting-on-render.md) and [ADR 0006](docs/decisions/0006-neon-for-production-postgres.md).

- **Deploys:** Render deploys `main` automatically, but only after GitHub Actions CI passes (`autoDeployTrigger: checksPass`).
- **Build:** `cd client && npm ci --include=dev && npm run build && cd ../server && npm ci --omit=dev`. Express serves the built site from `client/dist`; the site and API share one URL. (`NODE_ENV=production` would make a plain `npm ci` skip Vite and TypeScript, hence `--include=dev` for the client.)
- **On start:** `cd server && npm run migrate:up && npm run seed && npm start`. A failed migration, or content that doesn't match its images, means the new instance never passes its health check (`/api/v1/health`), so the previous deploy keeps serving.
- **No `rootDir`:** Render hides files outside a service's root directory, and the server reads `content/` and `media/` at the repo root, so the commands `cd server` themselves.
- **Environment variables:**

  | Variable | Source |
  | --- | --- |
  | `NODE_ENV`, `NODE_VERSION`, `TRUST_PROXY` | Fixed values in `render.yaml` |
  | `AUTH_SECRET` | Generated by Render |
  | `DATABASE_URL`, `CORS_ORIGINS`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Entered in the Render Dashboard when the Blueprint is created; never committed |
  | `PUBLIC_URL`, `PAYMENT_CURRENCY` | Fixed in `render.yaml` (the site's address, where Google and Stripe return visitors; the shop currency, `usd`) |
  | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAIL_TRANSPORT`, `RESEND_API_KEY`, `EMAIL_FROM` | Optional, added in the Render Dashboard; each feature stays off until set. See the [setup guide](docs/setup-google-and-email.md) |
  | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `PAYMENTS_MODE` | Optional, added in the Render Dashboard; payments stay off until both secrets are set, and the keys must match `PAYMENTS_MODE` (`test` unless set). See the [Stripe guide](docs/setup-stripe.md) and [Going live](docs/going-live.md) |

- **Database connection:** use Neon's **direct** connection string (connection pooling off, so the host has no `-pooler`), with `sslmode=verify-full`. The migration tool takes a lock that Neon's pooled connections can't hold. TLS verifies Neon's certificate, and `channel_binding=require` is honored (see `server/src/db/connection.js`).
- **Free plan limits:** the API sleeps after 15 minutes idle, so the first request then takes a while. The Neon database sleeps after 5 minutes idle (it wakes in under a second), is limited to 1 GB, and keeps only 6 hours of restore history. Move to plans with real backups before real customers use the site.

**First-time setup:**
1. In Neon, create a project (Postgres 17, AWS US West / Oregon) and copy the direct connection string. Change `sslmode=require` to `sslmode=verify-full`.
2. In the Render Dashboard, choose New → Blueprint, then connect this repository.
3. Enter values for `DATABASE_URL`, `CORS_ORIGINS` (the service's own URL: the site is served from it), `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.
4. Apply, then check `https://<service>.onrender.com/api/v1/health`.

## Design decisions

Architecture Decision Records live in [docs/decisions/](docs/decisions/):

- [0001: Record architecture decisions](docs/decisions/0001-record-architecture-decisions.md)
- [0002: ES modules and Vitest](docs/decisions/0002-es-modules-and-vitest.md)
- [0003: Database migrations and schema conventions](docs/decisions/0003-database-schema-conventions.md)
- [0004: Authentication with server-side sessions stored in Postgres](docs/decisions/0004-server-sessions-in-postgres.md)
- [0005: Host on Render, defined as a Blueprint](docs/decisions/0005-hosting-on-render.md)
- [0006: Host the production database on Neon](docs/decisions/0006-neon-for-production-postgres.md)
- [0007: Artwork content in files, images processed locally and committed](docs/decisions/0007-content-files-and-media-pipeline.md)
- [0008: TypeScript on the server through Node's type stripping](docs/decisions/0008-typescript-with-node-type-stripping.md)
- [0009: React client: same origin, CSS Modules, TanStack Query](docs/decisions/0009-react-client-stack.md)
- [0010: Email-verified sign-up and Google sign-in](docs/decisions/0010-email-verification-and-google-sign-in.md)
- [0011: Stripe Checkout payments, webhooks, and refunds](docs/decisions/0011-stripe-payments.md)
- [0012: Account deletion by anonymization](docs/decisions/0012-account-deletion-by-anonymization.md)
- [0013: Giving through Digital Humani](docs/decisions/0013-giving-through-digital-humani.md)
- [0014: Password reset and email change by emailed code](docs/decisions/0014-password-reset-and-email-change.md)
- [0015: Admin screens and the monthly report](docs/decisions/0015-admin-screens-and-monthly-report.md)
- [0016: Commission files on Cloudflare R2](docs/decisions/0016-commission-files-on-r2.md)
- [0017: US shipping with Shippo](docs/decisions/0017-us-shipping-with-shippo.md)
- [0018: Shipping labels and tracking](docs/decisions/0018-shipping-labels-and-tracking.md)
- [0019: Shop catalog](docs/decisions/0019-shop-catalog.md)
- [0020: Shop cart and checkout](docs/decisions/0020-shop-cart-and-checkout.md)
- [0021: Shipping for shop orders](docs/decisions/0021-shop-shipping.md)
- [0022: Trees for shop orders](docs/decisions/0022-trees-for-shop-orders.md)
- [0023: Emails through an outbox in Postgres](docs/decisions/0023-email-outbox-in-postgres.md)
- [0024: Quote expiry and reminders](docs/decisions/0024-quote-expiry-and-reminders.md)
- [0025: Commission messaging](docs/decisions/0025-commission-messaging.md)
- [0026: Customizable shop items](docs/decisions/0026-customizable-shop-items.md)
- [0027: Going live: test and real money, and quotes at the owner's price](docs/decisions/0027-going-live.md)
- [0028: Sales tax with Stripe Tax](docs/decisions/0028-sales-tax-with-stripe-tax.md)

## Roadmap

Planned and deferred work is tracked in [docs/backlog.md](docs/backlog.md). The full product vision is in [docs/proposal.md](docs/proposal.md).

## License

The source code is released under the [MIT License](LICENSE). The artwork, photographs, and the Marigold & Ink name and logo are **not** covered by that license. All rights are reserved.
