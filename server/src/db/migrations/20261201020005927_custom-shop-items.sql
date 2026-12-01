-- Up Migration

-- Customizable shop items (milestone 14b, ADR 0026): the owner marks a product as
-- customizable; a customer can then ask for colors or a design at checkout, and add photos
-- of what they have in mind on the order page.

ALTER TABLE products
  ADD COLUMN customizable boolean NOT NULL DEFAULT false;

-- Copied from the product at checkout, like its name and price, so a later change to the
-- product doesn't change what was ordered. The request is optional plain text.
ALTER TABLE order_items
  ADD COLUMN customizable  boolean NOT NULL DEFAULT false,
  ADD COLUMN customization text,
  ADD CONSTRAINT order_items_customization_check CHECK (
    customization IS NULL OR (customizable AND length(btrim(customization)) BETWEEN 1 AND 500)
  );

-- A customer's photos for a customizable item (up to 3 each, checked by the service). The
-- bytes live in private storage, re-encoded with no metadata; this row records them. Never
-- changed once added (only deleted), so there's no updated_at.
CREATE TABLE order_item_photos (
  id                  bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_item_id       bigint      NOT NULL REFERENCES order_items (id) ON DELETE RESTRICT,
  uploaded_by_user_id bigint      NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  storage_key         text        NOT NULL,
  original_filename   text,
  content_type        text        NOT NULL,
  size_bytes          integer     NOT NULL,
  width               integer     NOT NULL,
  height              integer     NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT order_item_photos_storage_key_key UNIQUE (storage_key),
  CONSTRAINT order_item_photos_size_check CHECK (size_bytes > 0),
  CONSTRAINT order_item_photos_dimensions_check CHECK (width > 0 AND height > 0),
  CONSTRAINT order_item_photos_content_type_check CHECK (content_type = 'image/jpeg'),
  CONSTRAINT order_item_photos_original_filename_check CHECK (
    original_filename IS NULL OR char_length(original_filename) BETWEEN 1 AND 200
  )
);
CREATE INDEX order_item_photos_item_idx ON order_item_photos (order_item_id);

-- Down Migration

DROP TABLE order_item_photos;
ALTER TABLE order_items
  DROP CONSTRAINT order_items_customization_check,
  DROP COLUMN customization,
  DROP COLUMN customizable;
ALTER TABLE products DROP COLUMN customizable;
