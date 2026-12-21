-- The buyer and selected variant are the only identifiers stored with cart quantities.
-- Prices, publication state, availability, and store ownership are read live.
CREATE TABLE public.shopper_cart_items (
  buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  variant_id uuid NOT NULL REFERENCES public.variants(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (buyer_id, variant_id)
);

CREATE INDEX shopper_cart_variant_idx ON public.shopper_cart_items (variant_id);

COMMENT ON TABLE public.shopper_cart_items IS
  'Buyer-scoped selections only. Adding a cart line never reserves inventory or creates an order.';
