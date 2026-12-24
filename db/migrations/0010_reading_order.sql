-- Reading order of notions and chunks, from their order in the pack files (#80). Written by `pnpm pack:load`.
-- Null in a database loaded before this migration, until the pack is loaded again: readers fall back to an order
-- by ID and chunk type.

ALTER TABLE notions ADD COLUMN position int CHECK (position > 0);
ALTER TABLE chunks ADD COLUMN position int CHECK (position > 0);
