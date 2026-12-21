BEGIN;
-- Existing identity remains the issuer. This separate schema only exposes
-- purpose-built reads to a restricted runtime role (granted separately).
CREATE SCHEMA IF NOT EXISTS buyer_edge;
REVOKE ALL ON SCHEMA buyer_edge FROM PUBLIC;

CREATE FUNCTION buyer_edge.active_buyer(p_user uuid,p_session uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s.user_id
    JOIN public.user_roles r ON r.user_id=u.id AND r.role='buyer' AND r.revoked_at IS NULL
    WHERE s.id=p_session AND s.user_id=p_user AND s.status='active'
      AND s.expires_at>statement_timestamp() AND u.status='active'
  );
$$;
REVOKE ALL ON FUNCTION buyer_edge.active_buyer(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION buyer_edge.read_account(p_user uuid,p_session uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
  SELECT jsonb_build_object(
    'profile',jsonb_build_object('email',u.email,'displayName',coalesce(u.display_name,''),
      'emailVerified',u.email_verified_at IS NOT NULL,'avatarStyle',coalesce(pref.avatar_style,'initials'),
      'coverStyle',coalesce(pref.cover_style,'ink')),
    'addresses',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',a.id,'label',a.label,'recipient',a.recipient,'line',a.line,'district',a.district,'province',a.province,
      'postalCode',a.postal_code,'isDefault',a.is_default) ORDER BY a.is_default DESC,a.created_at,a.id)
      FROM public.buyer_addresses a WHERE a.buyer_id=u.id),'[]'::jsonb)
  )
  FROM public.users u LEFT JOIN public.buyer_preferences pref ON pref.buyer_id=u.id
  WHERE u.id=p_user AND buyer_edge.active_buyer(p_user,p_session);
$$;
REVOKE ALL ON FUNCTION buyer_edge.read_account(uuid,uuid) FROM PUBLIC;

CREATE FUNCTION buyer_edge.read_cart(p_user uuid,p_session uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
  WITH lines AS (
    SELECT c.variant_id,c.quantity,c.created_at,a.*,
      a.price::numeric*c.quantity AS line_total,
      CASE WHEN a.price IS NULL THEN 'not_public'
           WHEN a.price<0 OR a.price::numeric*c.quantity>9007199254740991 THEN 'invalid_price'
           WHEN a.free_stock<c.quantity THEN 'stock_changed'
           ELSE 'available' END AS status
    FROM public.shopper_cart_items c
    LEFT JOIN LATERAL (
      SELECT p.id AS product_id,p.title,s.id AS store_id,s.name AS store_name,
        v.sku,v.price_satang AS price,v.stock-v.reserved AS free_stock
      FROM public.variants v
      JOIN public.products p ON p.id=v.product_id AND p.status='published'
      JOIN public.stores s ON s.id=p.store_id AND s.status='approved'
      WHERE v.id=c.variant_id
    ) a ON true
    WHERE c.buyer_id=p_user
    ORDER BY c.created_at,c.variant_id LIMIT 101
  ), totals AS (
    SELECT coalesce(sum(line_total) FILTER (WHERE status='available'),0) AS subtotal,
      coalesce(bool_or(status<>'available'),false) AS unavailable,count(*) AS count
    FROM lines
  )
  SELECT jsonb_build_object(
    'currency','THB',
    'subtotalSatang',CASE WHEN subtotal<=9007199254740991 THEN subtotal END,
    'hasUnavailableItems',unavailable,
    'items',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'variantId',variant_id,'quantity',quantity,'status',status,'productId',product_id,
      'title',title,'sku',sku,'storeId',store_id,'storeName',store_name,
      'unitPriceSatang',CASE WHEN price BETWEEN 0 AND 9007199254740991 THEN price END,
      'lineTotalSatang',CASE WHEN status='available' THEN line_total END) ORDER BY created_at,variant_id)
      FROM lines),'[]'::jsonb))
  FROM totals WHERE count<=100 AND buyer_edge.active_buyer(p_user,p_session);
$$;
REVOKE ALL ON FUNCTION buyer_edge.read_cart(uuid,uuid) FROM PUBLIC;
COMMIT;
