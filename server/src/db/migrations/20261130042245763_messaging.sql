-- Up Migration

-- Messaging (milestone 14, ADR 0025). The messages table has existed since milestone 2; this
-- caps a message's length and indexes the unread ones.

-- Plain text, up to 5,000 characters (the API checks the same limit).
ALTER TABLE messages ADD CONSTRAINT messages_body_length_check
  CHECK (char_length(body) <= 5000);

-- Unread counts and "mark as read" look only at a thread's unread messages.
CREATE INDEX messages_unread_idx ON messages (commission_id) WHERE read_at IS NULL;

-- Down Migration

DROP INDEX messages_unread_idx;
ALTER TABLE messages DROP CONSTRAINT messages_body_length_check;
