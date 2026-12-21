BEGIN;
CREATE INDEX IF NOT EXISTS staging_order_groups_buyer_recent
  ON public.staging_order_groups (buyer_id, created_at DESC, id DESC);
COMMIT;
