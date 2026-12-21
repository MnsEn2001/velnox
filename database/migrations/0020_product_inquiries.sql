-- A thread remains bound to the product's original store; a future transfer cannot
-- silently move the history unless a separate explicit migration handles the policy.
CREATE UNIQUE INDEX products_inquiry_id_store ON products (id, store_id);

CREATE TABLE product_inquiries (
  id uuid PRIMARY KEY,
  buyer_id uuid NOT NULL REFERENCES users(id),
  product_id uuid NOT NULL,
  store_id uuid NOT NULL,
  FOREIGN KEY (product_id, store_id) REFERENCES products(id, store_id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (buyer_id, product_id)
);
CREATE INDEX product_inquiries_buyer_recent ON product_inquiries (buyer_id, updated_at DESC, id DESC);
CREATE INDEX product_inquiries_store_recent ON product_inquiries (store_id, updated_at DESC, id DESC);

CREATE TABLE product_inquiry_messages (
  id uuid PRIMARY KEY,
  inquiry_id uuid NOT NULL REFERENCES product_inquiries(id) ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('buyer', 'seller')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_inquiry_messages_recent ON product_inquiry_messages (inquiry_id, created_at DESC, id DESC);
