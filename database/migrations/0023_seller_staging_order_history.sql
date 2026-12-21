-- Find the newest staging parcels for a single seller without scanning the rest of the market.
CREATE INDEX orders_seller_staging_history
  ON public.orders (store_id, created_at DESC, id DESC)
  WHERE staging_group_id IS NOT NULL;

-- Bound each parcel projection to its own item rows, in a stable order.
CREATE INDEX order_items_seller_history_lookup ON public.order_items (order_id, id);
