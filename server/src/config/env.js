import { z } from 'zod';

const commaSeparatedUrls = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.url()).min(1, 'must list at least one origin'));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url().optional(),
  TEST_DATABASE_URL: z.url().optional(),
  // Validated when present. It becomes required once something uses Redis (BullMQ, later).
  REDIS_URL: z.url().optional(),
  AUTH_SECRET: z.string().min(32, 'must be at least 32 characters'),
  CORS_ORIGINS: commaSeparatedUrls,
  // Number of reverse proxies in front of the app (1 on Render). Needed so req.ip is
  // the real client IP (rate limiting) and req.secure is true behind HTTPS (cookies).
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // The shop (milestone 12, ADR 0019): closed (visible to the admin only) until set to true.
  SHOP_OPEN: z.enum(['true', 'false']).default('false'),
  // bcrypt work factor: each +1 doubles hashing time. Tests use the minimum (4) for speed.
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  SESSION_MAX_AGE_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  // Failed logins allowed per IP + email per window, and registrations per IP per window.
  RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().min(1).default(10),
  RATE_LIMIT_LOGIN_WINDOW_MINUTES: z.coerce.number().int().min(1).default(15),
  RATE_LIMIT_REGISTER_MAX: z.coerce.number().int().min(1).default(5),
  RATE_LIMIT_REGISTER_WINDOW_MINUTES: z.coerce.number().int().min(1).default(60),
  // Business values set by the owner. Deliberately no defaults: the app refuses to
  // start rather than quietly charge a made-up deposit or allow a made-up revision count.
  DEPOSIT_PERCENT: z.coerce
    .number()
    .min(0)
    .max(100)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, {
      message: 'may have at most two decimal places',
    }),
  COMMISSION_REVISION_LIMIT: z.coerce.number().int().min(0).max(20),

  // The site's public address, e.g. https://marigold-and-ink-api.onrender.com. Google sends
  // visitors back to <PUBLIC_URL>/api/v1/auth/google/callback.
  PUBLIC_URL: z
    .url()
    .transform((url) => url.replace(/\/+$/, ''))
    .optional(),
  // "Continue with Google": both or neither (checked below). Secret: .env / Render only.
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  // How sign-up codes are sent: 'resend' (real email) or 'log' (printed to the server log,
  // development only). Defaults to 'log' outside production, and to off in production.
  EMAIL_TRANSPORT: z.enum(['resend', 'log']).optional(),
  RESEND_API_KEY: z.string().min(1).optional(),
  // Sender, e.g. "Marigold & Ink <hello@yourdomain.com>"; the domain must be verified in Resend.
  EMAIL_FROM: z.string().min(3).optional(),

  // Stripe payments: the two secrets switch payments on, and then all three are required
  // (checked below). The currency alone may be set in advance. Secrets: .env / Render only.
  STRIPE_SECRET_KEY: z
    .string()
    .regex(/^(sk|rk)_(test|live)_\w+$/, 'must be a Stripe secret key (sk_test_… or sk_live_…)')
    .optional(),
  // Test or real money (milestone 14c, ADR 0027). 'test' unless set: real money is only ever
  // taken on purpose. 'live' needs production, live keys for Stripe and Shippo, and Digital
  // Humani's production environment (checked below); 'test' refuses every live key.
  PAYMENTS_MODE: z.enum(['test', 'live']).default('test'),
  // Sales tax through Stripe Tax (milestone 14d, ADR 0028): 'on' adds tax at checkout from
  // the customer's address, where the owner has a registration in Stripe. Stripe refuses
  // tax requests until Stripe Tax is activated (in each mode), so it's off unless set.
  STRIPE_TAX: z.enum(['on', 'off']).default('off'),
  // Optional product tax codes (txcd_…) for digital commissions and for shop items, if the
  // owner's tax professional says they differ. Without them, Stripe's preset code applies.
  STRIPE_TAX_CODE_DIGITAL: z
    .string()
    .regex(/^txcd_\d{8}$/, 'must be a Stripe tax code, e.g. txcd_10000000')
    .optional(),
  STRIPE_TAX_CODE_SHOP: z
    .string()
    .regex(/^txcd_\d{8}$/, 'must be a Stripe tax code, e.g. txcd_99999999')
    .optional(),
  // Signs webhook deliveries: from `stripe listen` locally, or the Dashboard endpoint.
  STRIPE_WEBHOOK_SECRET: z
    .string()
    .regex(/^whsec_\w+$/, 'must start with whsec_')
    .optional(),
  // ISO 4217 code the shop charges in, set by the owner (no default).
  PAYMENT_CURRENCY: z
    .string()
    .transform((value) => value.toLowerCase())
    .pipe(z.string().regex(/^[a-z]{3}$/, 'must be a 3-letter currency code, e.g. usd'))
    .optional(),

  // Giving (milestone 8): trees requested through Digital Humani when a commission is fully
  // paid. The API key switches it on, and then all of these are required (checked below).
  // Secrets: .env / Render only. See docs/setup-digital-humani.md.
  DIGITALHUMANI_API_KEY: z.string().min(1).optional(),
  DIGITALHUMANI_ENTERPRISE_ID: z.string().min(1).optional(),
  // Which planting project the trees go to (from Digital Humani's project list).
  DIGITALHUMANI_PROJECT_ID: z.string().min(1).optional(),
  // sandbox: free test requests, no real trees. production: real trees, invoiced to the owner.
  DIGITALHUMANI_ENVIRONMENT: z.enum(['sandbox', 'production']).optional(),
  // The share of each commission's full price that goes to trees. An owner-set business
  // value: no default.
  DONATION_PERCENT: z.coerce
    .number()
    .gt(0)
    .max(100)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-9, {
      message: 'may have at most two decimal places',
    })
    .optional(),

  // Files (milestone 10): reference photos, watermarked previews, and final files, kept
  // in a private Cloudflare R2 bucket. All four switch it on together (checked below).
  // Secrets: .env / Render only. See docs/setup-r2.md.
  R2_ACCOUNT_ID: z
    .string()
    .regex(/^[0-9a-f]{32}$/, 'must be the 32-character account ID from the R2 dashboard')
    .optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  // Bucket names: 3–63 lowercase letters, digits, and hyphens.
  R2_BUCKET: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/, 'must be an R2 bucket name')
    .optional(),

  // Shipping (milestone 11, ADR 0017): Shippo checks addresses and prices postage for
  // physical commissions. The key, the packaging fee, and the return address switch it on
  // together (checked below). Secrets and the address: .env / Render only, never the repo.
  // See docs/setup-shippo.md.
  SHIPPO_API_KEY: z
    .string()
    .regex(/^shippo_(test|live)_\w+$/, 'must be a Shippo API token (shippo_test_...)')
    .optional(),
  // Added to the postage on every shipment. An owner-set business value: no default.
  PACKAGING_FEE_CENTS: z.coerce.number().int().min(0).max(100_000).optional(),
  // The return address printed on labels.
  SHIP_FROM_NAME: z.string().min(1).max(100).optional(),
  SHIP_FROM_STREET1: z.string().min(1).max(100).optional(),
  SHIP_FROM_STREET2: z.string().min(1).max(100).optional(),
  SHIP_FROM_CITY: z.string().min(1).max(60).optional(),
  SHIP_FROM_STATE: z
    .string()
    .regex(/^[A-Z]{2}$/, 'must be a two-letter state code, e.g. NY')
    .optional(),
  SHIP_FROM_ZIP: z
    .string()
    .regex(/^[0-9]{5}(-[0-9]{4})?$/, 'must be a ZIP code, e.g. 10001')
    .optional(),
  // The sender's contact details, which USPS requires on every label (milestone 11b).
  // Optional so the site still starts without them; labels can't be bought until both are
  // set. Private: .env / Render only.
  SHIP_FROM_EMAIL: z.email().max(254).optional(),
  SHIP_FROM_PHONE: z
    .string()
    .regex(/^\+?[0-9 ().-]{10,20}$/, 'must be a phone number, e.g. 212-555-0100')
    .optional(),
  // The secret part of the tracking webhook's link (milestone 11b): Shippo calls
  // <PUBLIC_URL>/api/v1/webhooks/shippo?token=<this>. Optional: without it, tracking is
  // still checked once a day. Generate with: openssl rand -hex 32
  SHIPPO_WEBHOOK_TOKEN: z
    .string()
    .regex(/^[A-Za-z0-9_-]{32,128}$/, 'must be 32 to 128 letters, digits, - or _')
    .optional(),
});

const STRIPE_KEYS = ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'PAYMENT_CURRENCY'];
const FILES_KEYS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'];
// Optional: SHIP_FROM_STREET2, SHIP_FROM_EMAIL and SHIP_FROM_PHONE (needed for labels), and
// SHIPPO_WEBHOOK_TOKEN.
const SHIPPING_KEYS = [
  'SHIPPO_API_KEY',
  'PACKAGING_FEE_CENTS',
  'SHIP_FROM_NAME',
  'SHIP_FROM_STREET1',
  'SHIP_FROM_CITY',
  'SHIP_FROM_STATE',
  'SHIP_FROM_ZIP',
];
const GIVING_KEYS = [
  'DIGITALHUMANI_API_KEY',
  'DIGITALHUMANI_ENTERPRISE_ID',
  'DIGITALHUMANI_PROJECT_ID',
  'DIGITALHUMANI_ENVIRONMENT',
  'DONATION_PERCENT',
];

/**
 * Settings that only make sense together (Google sign-in, real email). Like the database
 * check, these run outside zod so every problem is reported at once.
 */
function groupProblems(env) {
  const problems = [];
  const nodeEnv = env.NODE_ENV ?? 'development';

  if (Boolean(env.GOOGLE_CLIENT_ID) !== Boolean(env.GOOGLE_CLIENT_SECRET)) {
    problems.push('✖ set both or neither\n  → at GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET');
  }
  if (env.GOOGLE_CLIENT_ID && !env.PUBLIC_URL) {
    problems.push(
      '✖ is required for Google sign-in (Google redirects back to it)\n  → at PUBLIC_URL',
    );
  }

  const transport = emailTransport(env);
  if (transport === 'log' && nodeEnv === 'production') {
    problems.push(
      "✖ 'log' would put sign-up codes in production logs; use 'resend'\n  → at EMAIL_TRANSPORT",
    );
  }
  if (transport === 'resend') {
    // PUBLIC_URL too: real emails link back to the site, and a bare "/login" isn't a link.
    for (const key of ['RESEND_API_KEY', 'EMAIL_FROM', 'PUBLIC_URL']) {
      if (!env[key]) problems.push(`✖ is required when EMAIL_TRANSPORT=resend\n  → at ${key}`);
    }
  }

  const paymentsOn = Boolean(env.STRIPE_SECRET_KEY || env.STRIPE_WEBHOOK_SECRET);
  for (const key of STRIPE_KEYS) {
    if (paymentsOn && !env[key]) {
      problems.push(`✖ is required for payments (with the other Stripe settings)\n  → at ${key}`);
    }
  }
  if (env.STRIPE_TAX === 'on' && !paymentsOn) {
    problems.push('✖ sales tax needs payments switched on\n  → at STRIPE_SECRET_KEY');
  }
  if (paymentsOn && !env.PUBLIC_URL) {
    problems.push(
      '✖ is required for payments (Stripe sends the visitor back to it)\n  → at PUBLIC_URL',
    );
  }

  const givingOn = GIVING_KEYS.slice(0, 4).some((key) => env[key]);
  for (const key of GIVING_KEYS) {
    if (givingOn && !env[key]) {
      problems.push(
        `✖ is required for giving (with the other Digital Humani settings)\n  → at ${key}`,
      );
    }
  }
  if (givingOn && !paymentsOn) {
    problems.push(
      '✖ giving needs payments switched on (trees follow paid commissions)\n  → at STRIPE_SECRET_KEY',
    );
  }
  const filesOn = FILES_KEYS.some((key) => env[key]);
  for (const key of FILES_KEYS) {
    if (filesOn && !env[key]) {
      problems.push(`✖ is required for file uploads (with the other R2 settings)\n  → at ${key}`);
    }
  }
  const shippingOn = [
    ...SHIPPING_KEYS,
    'SHIP_FROM_STREET2',
    'SHIP_FROM_EMAIL',
    'SHIP_FROM_PHONE',
    'SHIPPO_WEBHOOK_TOKEN',
  ].some((key) => env[key] !== undefined);
  for (const key of SHIPPING_KEYS) {
    if (shippingOn && env[key] === undefined) {
      problems.push(`✖ is required for shipping (with the other shipping settings)\n  → at ${key}`);
    }
  }
  if (shippingOn && !paymentsOn) {
    problems.push(
      '✖ shipping needs payments switched on (postage is charged with the final payment)\n  → at STRIPE_SECRET_KEY',
    );
  }
  // Opening the shop (milestone 12d): customers must be able to pay and get their orders.
  if (env.SHOP_OPEN === 'true') {
    if (!paymentsOn) {
      problems.push(
        '✖ the shop needs payments switched on (orders are paid at checkout)\n  → at STRIPE_SECRET_KEY',
      );
    }
    if (!shippingOn) {
      problems.push(
        '✖ the shop needs shipping switched on (orders are shipped)\n  → at SHIPPO_API_KEY',
      );
    }
  }
  problems.push(...modeProblems(env, { paymentsOn, shippingOn, givingOn }));
  return problems.length ? problems.join('\n') : null;
}

/**
 * Test or real money (milestone 14c, ADR 0027): every service must agree with
 * PAYMENTS_MODE. In test mode a live key would buy real postage or plant real trees with
 * no real income behind them; in live mode a test key would take no money, or buy labels
 * that ship nothing. Live mode is for production only.
 */
function modeProblems(env, { paymentsOn, shippingOn, givingOn }) {
  const problems = [];
  const live = env.PAYMENTS_MODE === 'live';
  const want = live ? 'live' : 'test';
  if (live && (env.NODE_ENV ?? 'development') !== 'production') {
    problems.push('✖ live payments only run in production\n  → at PAYMENTS_MODE');
  }
  if (live && !paymentsOn) {
    problems.push('✖ live mode needs the live Stripe keys\n  → at STRIPE_SECRET_KEY');
  }
  if (env.STRIPE_SECRET_KEY && !env.STRIPE_SECRET_KEY.includes(`_${want}_`)) {
    problems.push(
      `✖ PAYMENTS_MODE is '${want}', so use a ${want}-mode key (sk_${want}_…)\n  → at STRIPE_SECRET_KEY`,
    );
  }
  if (shippingOn && env.SHIPPO_API_KEY && !env.SHIPPO_API_KEY.startsWith(`shippo_${want}_`)) {
    problems.push(
      live
        ? "✖ live payments need real labels; use a 'shippo_live_' token\n  → at SHIPPO_API_KEY"
        : "✖ a live token buys real postage while payments are test-only; use a 'shippo_test_' token\n  → at SHIPPO_API_KEY",
    );
  }
  if (givingOn && env.DIGITALHUMANI_ENVIRONMENT !== (live ? 'production' : 'sandbox')) {
    problems.push(
      live
        ? "✖ live payments promise real trees; use 'production'\n  → at DIGITALHUMANI_ENVIRONMENT"
        : "✖ 'production' plants real trees, paid for by the owner, while payments are test-only; use 'sandbox'\n  → at DIGITALHUMANI_ENVIRONMENT",
    );
  }
  return problems;
}

function emailTransport(env) {
  if (env.EMAIL_TRANSPORT) return env.EMAIL_TRANSPORT;
  return (env.NODE_ENV ?? 'development') === 'production' ? undefined : 'log';
}

/**
 * Tests always use the separate test database; everything else uses DATABASE_URL.
 * Checked outside the zod schema on purpose: zod skips object-level refinements when a
 * field is missing entirely, which would hide this error behind the others. Checking it
 * separately keeps the promise of reporting every problem at once.
 */
function missingDatabaseVar(env) {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const requiredDbVar = nodeEnv === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  return env[requiredDbVar]
    ? null
    : `✖ is required when NODE_ENV=${nodeEnv}\n  → at ${requiredDbVar}`;
}

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

/**
 * Validates raw environment variables and returns a typed, frozen config object.
 * Pure function: takes the env as an argument so it can be unit tested.
 */
export function loadConfig(rawEnv) {
  // Treat empty strings (e.g. `AUTH_SECRET=` in .env) as missing.
  const env = Object.fromEntries(Object.entries(rawEnv).filter(([, value]) => value !== ''));

  const result = envSchema.safeParse(env);
  const problems = [
    result.success ? null : z.prettifyError(result.error),
    missingDatabaseVar(env),
    groupProblems(env),
  ].filter(Boolean);

  if (problems.length > 0) {
    throw new ConfigError(
      `Invalid environment configuration:\n${problems.join('\n')}\n` +
        'Copy .env.example to .env and fill in the missing values.',
    );
  }

  const e = result.data;
  return Object.freeze({
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    isTest: e.NODE_ENV === 'test',
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.NODE_ENV === 'test' ? e.TEST_DATABASE_URL : e.DATABASE_URL,
    redisUrl: e.REDIS_URL,
    authSecret: e.AUTH_SECRET,
    corsOrigins: Object.freeze(e.CORS_ORIGINS),
    trustProxy: e.TRUST_PROXY,
    shopOpen: e.SHOP_OPEN === 'true',
    bcryptRounds: e.BCRYPT_ROUNDS,
    sessionMaxAgeMs: e.SESSION_MAX_AGE_DAYS * 24 * 60 * 60 * 1000,
    rateLimits: Object.freeze({
      login: {
        limit: e.RATE_LIMIT_LOGIN_MAX,
        windowMs: e.RATE_LIMIT_LOGIN_WINDOW_MINUTES * 60_000,
      },
      register: {
        limit: e.RATE_LIMIT_REGISTER_MAX,
        windowMs: e.RATE_LIMIT_REGISTER_WINDOW_MINUTES * 60_000,
      },
    }),
    depositPercent: e.DEPOSIT_PERCENT,
    commissionRevisionLimit: e.COMMISSION_REVISION_LIMIT,
    publicUrl: e.PUBLIC_URL ?? null,
    // null = "Continue with Google" is off (the button is hidden).
    google: e.GOOGLE_CLIENT_ID
      ? Object.freeze({
          clientId: e.GOOGLE_CLIENT_ID,
          clientSecret: e.GOOGLE_CLIENT_SECRET,
          redirectUri: `${e.PUBLIC_URL}/api/v1/auth/google/callback`,
        })
      : null,
    // null = email sign-up is off (no way to send codes).
    email: (() => {
      const transport = emailTransport(e);
      if (transport === 'resend') {
        return Object.freeze({ transport, apiKey: e.RESEND_API_KEY, from: e.EMAIL_FROM });
      }
      return transport === 'log' ? Object.freeze({ transport }) : null;
    })(),
    // The shop's currency, known even before payments are switched on (to show prices).
    paymentCurrency: e.PAYMENT_CURRENCY ?? null,
    // null = payments are off (payment routes answer 503 PAYMENTS_UNAVAILABLE).
    stripe: e.STRIPE_SECRET_KEY
      ? Object.freeze({
          secretKey: e.STRIPE_SECRET_KEY,
          webhookSecret: e.STRIPE_WEBHOOK_SECRET,
          currency: e.PAYMENT_CURRENCY,
          mode: e.PAYMENTS_MODE,
          // null = no sales tax at checkout (ADR 0028).
          tax:
            e.STRIPE_TAX === 'on'
              ? Object.freeze({
                  digitalTaxCode: e.STRIPE_TAX_CODE_DIGITAL ?? null,
                  shopTaxCode: e.STRIPE_TAX_CODE_SHOP ?? null,
                })
              : null,
        })
      : null,
    // null = giving is off: no donations are recorded and no trees are requested.
    giving: e.DIGITALHUMANI_API_KEY
      ? Object.freeze({
          apiKey: e.DIGITALHUMANI_API_KEY,
          enterpriseId: e.DIGITALHUMANI_ENTERPRISE_ID,
          projectId: e.DIGITALHUMANI_PROJECT_ID,
          environment: e.DIGITALHUMANI_ENVIRONMENT,
          donationPercent: e.DONATION_PERCENT,
        })
      : null,
    // null = shipping is off: physical commissions can't take their final payment yet.
    shipping: e.SHIPPO_API_KEY
      ? Object.freeze({
          apiKey: e.SHIPPO_API_KEY,
          packagingFeeCents: e.PACKAGING_FEE_CENTS,
          from: Object.freeze({
            name: e.SHIP_FROM_NAME,
            street1: e.SHIP_FROM_STREET1,
            street2: e.SHIP_FROM_STREET2 ?? null,
            city: e.SHIP_FROM_CITY,
            state: e.SHIP_FROM_STATE,
            zip: e.SHIP_FROM_ZIP,
            email: e.SHIP_FROM_EMAIL ?? null,
            phone: e.SHIP_FROM_PHONE ?? null,
          }),
          webhookToken: e.SHIPPO_WEBHOOK_TOKEN ?? null,
        })
      : null,
    // null = file uploads are off: the file endpoints answer 503 FILES_UNAVAILABLE.
    files: e.R2_BUCKET
      ? Object.freeze({
          accountId: e.R2_ACCOUNT_ID,
          accessKeyId: e.R2_ACCESS_KEY_ID,
          secretAccessKey: e.R2_SECRET_ACCESS_KEY,
          bucket: e.R2_BUCKET,
        })
      : null,
  });
}

function loadConfigOrExit() {
  try {
    return loadConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    // Fail fast: print a readable message instead of a stack trace and refuse to boot.
    process.stderr.write(`\n${err.message}\n\n`);
    process.exit(1);
  }
}

export const config = loadConfigOrExit();
