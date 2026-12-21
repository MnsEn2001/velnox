BEGIN;
-- The row is a durable fence BEFORE any external Checkout creation.
-- A row is never deleted; a future verified reconciliation handler owns its transitions.
CREATE TABLE public.staging_payment_attempts (
  order_group_id uuid PRIMARY KEY REFERENCES public.staging_order_groups(id),
  provider_idempotency_key uuid NOT NULL UNIQUE,
  state text NOT NULL DEFAULT 'creating' CHECK (state IN ('creating','open','processing','paid','closed_unpaid')),
  payable_satang bigint NOT NULL CHECK (payable_satang > 0 AND payable_satang % 100 = 0),
  currency text NOT NULL CHECK (currency = 'thb'),
  checkout_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMIT;
