BEGIN;
ALTER TABLE public.staging_order_groups DROP CONSTRAINT staging_order_groups_status_check;
ALTER TABLE public.staging_order_groups ADD CONSTRAINT staging_order_groups_status_check
  CHECK (status IN ('unpaid_staging','cancelled','expired','paid_staging'));

ALTER TABLE public.staging_payment_attempts
  ADD COLUMN provider_session_id text UNIQUE CHECK (provider_session_id ~ '^cs_test_[A-Za-z0-9]+$'),
  ADD COLUMN provider_intent_id text UNIQUE CHECK (provider_intent_id ~ '^pi_[A-Za-z0-9]+$');
CREATE TABLE public.staging_stripe_events (
  event_id text PRIMARY KEY CHECK (event_id ~ '^evt_[A-Za-z0-9]+$'),
  order_group_id uuid NOT NULL REFERENCES public.staging_payment_attempts(order_group_id),
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
COMMIT;
