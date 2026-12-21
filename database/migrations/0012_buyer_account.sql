BEGIN;
CREATE TABLE public.buyer_preferences (
  buyer_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  avatar_style text NOT NULL CHECK (avatar_style IN ('initials','leaf','sun','wave')),
  cover_style text NOT NULL CHECK (cover_style IN ('ink','forest','sand','sky')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE public.buyer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 40),
  recipient text NOT NULL CHECK (char_length(recipient) BETWEEN 1 AND 80),
  line text NOT NULL CHECK (char_length(line) BETWEEN 1 AND 180),
  district text NOT NULL CHECK (char_length(district) BETWEEN 1 AND 80),
  province text NOT NULL CHECK (char_length(province) BETWEEN 1 AND 80),
  postal_code text NOT NULL CHECK (postal_code ~ '^[1-9][0-9]{4}$'),
  is_default boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX buyer_addresses_owner_idx ON public.buyer_addresses(buyer_id,created_at,id);
CREATE UNIQUE INDEX buyer_addresses_one_default ON public.buyer_addresses(buyer_id) WHERE is_default;
COMMIT;
