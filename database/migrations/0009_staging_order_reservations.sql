BEGIN;
CREATE TABLE IF NOT EXISTS public.staging_order_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid NOT NULL REFERENCES public.users(id),
  quote_id uuid NOT NULL UNIQUE REFERENCES public.checkout_quotes(id),
  idempotency_key uuid NOT NULL,
  status text NOT NULL DEFAULT 'unpaid_staging' CHECK (status IN ('unpaid_staging','cancelled','expired')),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  reservation_expires_at timestamptz NOT NULL,
  released_at timestamptz,
  CHECK (reservation_expires_at>created_at),
  CHECK ((status='unpaid_staging') = (released_at IS NULL)),
  UNIQUE (buyer_id,idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS staging_order_groups_buyer_open ON public.staging_order_groups (buyer_id) WHERE status='unpaid_staging';
CREATE INDEX IF NOT EXISTS staging_order_groups_reap ON public.staging_order_groups (reservation_expires_at,id) WHERE status='unpaid_staging';

ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS staging_group_id uuid REFERENCES public.staging_order_groups(id);
CREATE UNIQUE INDEX IF NOT EXISTS staging_group_store_order_unique ON public.orders (staging_group_id,store_id) WHERE staging_group_id IS NOT NULL;
COMMIT;
