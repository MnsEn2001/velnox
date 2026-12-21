-- Public storefront metadata; publication remains controlled by products/stores status.
ALTER TABLE products
    ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
    ADD COLUMN category text CHECK (category ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
    ADD COLUMN image_url text CHECK (char_length(image_url) <= 2048 AND image_url ~ '^https://');
CREATE INDEX products_published_catalog_id_idx ON products(id) WHERE status = 'published';
