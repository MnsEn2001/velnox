-- Starter PostgreSQL schema; extend through reviewed migrations before production.
CREATE TABLE users (id uuid PRIMARY KEY, email text UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE stores (id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id), name text NOT NULL, status text NOT NULL CHECK(status IN ('pending','approved','suspended')));
CREATE TABLE store_members (store_id uuid REFERENCES stores(id), user_id uuid REFERENCES users(id), role text NOT NULL, PRIMARY KEY(store_id,user_id));
CREATE TABLE products (id uuid PRIMARY KEY, store_id uuid NOT NULL REFERENCES stores(id), title text NOT NULL, status text NOT NULL CHECK(status IN ('draft','review','published','suspended')));
CREATE TABLE variants (id uuid PRIMARY KEY, product_id uuid NOT NULL REFERENCES products(id), sku text NOT NULL, price_satang bigint NOT NULL CHECK(price_satang>=0), stock integer NOT NULL CHECK(stock>=0), reserved integer NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=stock), UNIQUE(product_id,sku));
CREATE TABLE orders (id uuid PRIMARY KEY, buyer_id uuid NOT NULL REFERENCES users(id), store_id uuid NOT NULL REFERENCES stores(id), status text NOT NULL, total_satang bigint NOT NULL CHECK(total_satang>=0), currency char(3) NOT NULL DEFAULT 'THB', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE order_items (id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id), variant_id uuid NOT NULL REFERENCES variants(id), quantity integer NOT NULL CHECK(quantity>0), unit_satang bigint NOT NULL CHECK(unit_satang>=0), snapshot jsonb NOT NULL);
CREATE TABLE webhook_events (provider text NOT NULL, event_id text NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(provider,event_id));
CREATE TABLE outbox (id uuid PRIMARY KEY, type text NOT NULL, payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz);
CREATE INDEX products_store_idx ON products(store_id,status);
CREATE INDEX orders_buyer_idx ON orders(buyer_id,created_at DESC);
CREATE INDEX outbox_pending_idx ON outbox(created_at) WHERE published_at IS NULL;
