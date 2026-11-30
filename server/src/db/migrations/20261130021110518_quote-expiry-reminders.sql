-- Up Migration

-- Quote expiry and reminders (milestone 13b, ADR 0024).

-- When the current quote stops being payable: 14 calendar days after it was sent (the terms
-- of service, section 3B). Set when the quote is sent; kept on the commission so payments,
-- the commission page, and the reminder sweep read it without touching quotes.
ALTER TABLE commissions ADD COLUMN quote_expires_at timestamptz;

-- Quotes already out get 14 days from today, not from when they were sent: nothing expires
-- the moment this is deployed.
UPDATE commissions c
   SET quote_expires_at = greatest(q.sent_at, now()) + interval '14 days'
  FROM quotes q
 WHERE q.commission_id = c.id
   AND q.status = 'sent'
   AND c.status = 'quoted';

ALTER TABLE commissions ADD CONSTRAINT commissions_quote_expires_check
  CHECK (status <> 'quoted' OR quote_expires_at IS NOT NULL);

-- The reminders sent for each commission, once each (written in the transaction that
-- queues the email). Never changed afterwards, so no updated_at.
CREATE TABLE commission_reminders (
  id             bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  commission_id  bigint      NOT NULL REFERENCES commissions (id) ON DELETE RESTRICT,
  kind           text        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT commission_reminders_kind_check
    CHECK (kind IN ('quote_expiring', 'final_payment_1', 'final_payment_2')),
  CONSTRAINT commission_reminders_commission_kind_key UNIQUE (commission_id, kind)
);

-- Down Migration

DROP TABLE commission_reminders;
ALTER TABLE commissions
  DROP CONSTRAINT commissions_quote_expires_check,
  DROP COLUMN quote_expires_at;
