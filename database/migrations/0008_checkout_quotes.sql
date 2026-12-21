BEGIN;
CREATE TABLE IF NOT EXISTS public.checkout_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  postal_code text NOT NULL CHECK (postal_code ~ '^[0-9]{5}$'),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines)='array'),
  shipments jsonb NOT NULL CHECK (jsonb_typeof(shipments)='array'),
  subtotal_satang bigint NOT NULL CHECK (subtotal_satang BETWEEN 0 AND 9007199254740991),
  selection jsonb CHECK (selection IS NULL OR jsonb_typeof(selection)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS checkout_quotes_buyer_created ON public.checkout_quotes (buyer_id, created_at DESC);
COMMIT;
