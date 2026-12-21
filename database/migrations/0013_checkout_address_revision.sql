BEGIN;
ALTER TABLE public.buyer_addresses ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION public.bump_buyer_address_revision() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- A label/default preference is not a destination change.
  IF ROW(OLD.recipient,OLD.line,OLD.district,OLD.province,OLD.postal_code)
      IS DISTINCT FROM ROW(NEW.recipient,NEW.line,NEW.district,NEW.province,NEW.postal_code) THEN
    NEW.revision=gen_random_uuid();
  ELSE
    NEW.revision=OLD.revision;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER buyer_addresses_revision
BEFORE UPDATE ON public.buyer_addresses
FOR EACH ROW EXECUTE FUNCTION public.bump_buyer_address_revision();

-- Keep the opaque reference, not the complete address. No FK that would
-- prevent buyers deleting old addresses or silently reclassify stale quotes.
ALTER TABLE public.checkout_quotes
  ADD COLUMN address_id uuid,
  ADD COLUMN address_revision uuid,
  ADD CONSTRAINT checkout_quotes_address_binding CHECK ((address_id IS NULL) = (address_revision IS NULL));
COMMIT;
