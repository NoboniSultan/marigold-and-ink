-- Up Migration

-- Sales tax through Stripe Tax (milestone 14d, ADR 0028). Every amount stays before tax;
-- the tax Stripe added (or gave back) is kept beside it, so reports, refund limits, and
-- the tree amount never count tax as income.

-- On a deposit or final payment: the tax Stripe added. On a refund row: the tax it gave back.
ALTER TABLE payments
  ADD COLUMN tax_cents integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT payments_tax_cents_check CHECK (tax_cents >= 0);

ALTER TABLE orders
  ADD COLUMN tax_cents integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT orders_tax_cents_check CHECK (tax_cents >= 0);

ALTER TABLE order_refunds
  ADD COLUMN tax_cents integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT order_refunds_tax_cents_check CHECK (tax_cents >= 0);

-- A client's customer record in Stripe, holding their delivery address so Stripe Tax uses
-- it. One per account and mode: test and live Stripe have separate customers. Deleted with
-- the account (and the record in Stripe too).
CREATE TABLE stripe_customers (
  id                 bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id            bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  livemode           boolean     NOT NULL,
  stripe_customer_id text        NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT stripe_customers_user_mode_key UNIQUE (user_id, livemode),
  CONSTRAINT stripe_customers_stripe_customer_id_key UNIQUE (stripe_customer_id),
  CONSTRAINT stripe_customers_id_format_check CHECK (stripe_customer_id ~ '^cus_[A-Za-z0-9]+$')
);

CREATE TRIGGER stripe_customers_set_updated_at
  BEFORE UPDATE ON stripe_customers
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration

DROP TABLE stripe_customers;
ALTER TABLE order_refunds DROP CONSTRAINT order_refunds_tax_cents_check, DROP COLUMN tax_cents;
ALTER TABLE orders DROP CONSTRAINT orders_tax_cents_check, DROP COLUMN tax_cents;
ALTER TABLE payments DROP CONSTRAINT payments_tax_cents_check, DROP COLUMN tax_cents;
