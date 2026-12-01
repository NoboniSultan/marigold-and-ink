-- Up Migration

-- Test or real money (milestone 14c, ADR 0027). Every payment, order, and donation is
-- marked with the mode it was taken in. Until now the config refused live keys, so every
-- existing row is test money: the default marks them so. Reports, the public tree count,
-- and tree requests only count the current mode's rows.

ALTER TABLE payments ADD COLUMN livemode boolean NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN livemode boolean NOT NULL DEFAULT false;
-- A donation's mode is its payment's or order's (copied when it's recorded).
ALTER TABLE donations ADD COLUMN livemode boolean NOT NULL DEFAULT false;

-- Down Migration

ALTER TABLE donations DROP COLUMN livemode;
ALTER TABLE orders DROP COLUMN livemode;
ALTER TABLE payments DROP COLUMN livemode;
