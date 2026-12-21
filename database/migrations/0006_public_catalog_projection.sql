-- Public projection: stage/edge role gets SELECT on this view only, never on base tables.
CREATE VIEW public.velnox_public_catalog WITH (security_barrier = true) AS
SELECT p.id, p.title, p.description, p.category, p.image_url, p.store_id,
       s.name AS store_name,
       COALESCE(min(v.price_satang) FILTER (WHERE v.stock > v.reserved), min(v.price_satang))::text AS price_satang,
       bool_or(v.stock > v.reserved) AS available,
       json_agg(json_build_object('id', v.id, 'sku', v.sku, 'priceSatang', v.price_satang::text,
         'available', v.stock > v.reserved) ORDER BY v.price_satang, v.id) AS variants
FROM public.products p
JOIN public.stores s ON s.id = p.store_id AND s.status = 'approved'
JOIN public.variants v ON v.product_id = p.id
WHERE p.status = 'published'
GROUP BY p.id, s.id;
