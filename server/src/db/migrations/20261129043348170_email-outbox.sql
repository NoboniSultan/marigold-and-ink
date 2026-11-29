-- Up Migration

-- Emails waiting to be sent, or recently sent (milestone 13, ADR 0023). A row is written in
-- the same transaction as the change it reports, so an email exists exactly when its change
-- committed. The sender retries failures, then gives up (failed). Sent and failed rows are
-- deleted after 30 days; deleting an account deletes its rows.
CREATE TABLE email_outbox (
  id               bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- What the email is about, such as 'commission.quoted' (for logs and tests).
  kind             text        NOT NULL,
  -- The person it's for, when they have an account (null: an address only).
  user_id          bigint      REFERENCES users (id) ON DELETE CASCADE,
  recipient        citext      NOT NULL,
  subject          text        NOT NULL,
  text_body        text        NOT NULL,
  html_body        text        NOT NULL,
  status           text        NOT NULL DEFAULT 'pending',
  attempts         integer     NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  last_error       text,
  sent_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT email_outbox_kind_check CHECK (kind ~ '^[a-z_]+(\.[a-z_]+)*$' AND length(kind) <= 60),
  CONSTRAINT email_outbox_status_check CHECK (status IN ('pending', 'sent', 'failed')),
  CONSTRAINT email_outbox_attempts_check CHECK (attempts >= 0),
  CONSTRAINT email_outbox_sent_check CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  CONSTRAINT email_outbox_text_check CHECK (
    length(recipient) BETWEEN 3 AND 320
    AND length(subject) BETWEEN 1 AND 300
    AND (last_error IS NULL OR length(last_error) <= 500)
  )
);

CREATE TRIGGER email_outbox_set_updated_at
  BEFORE UPDATE ON email_outbox
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The sender's question: what's due now?
CREATE INDEX email_outbox_due_idx ON email_outbox (next_attempt_at) WHERE status = 'pending';
-- Account deletion removes a person's emails.
CREATE INDEX email_outbox_user_id_idx ON email_outbox (user_id);

-- Down Migration

DROP TABLE email_outbox;
