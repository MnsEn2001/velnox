BEGIN;
-- This function is the only capability granted to the edge cart write role.
-- It cannot mutate prices, inventory, orders, sessions, or other buyers.
CREATE FUNCTION buyer_edge.write_cart(p_user uuid,p_session uuid,p_variant uuid,p_quantity integer)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE
  available_stock integer;
  current_price bigint;
  cart_lines integer;
  same_variant boolean;
  new_view jsonb;
BEGIN
  IF p_variant IS NULL OR (p_quantity IS NOT NULL AND (p_quantity<1 OR p_quantity>99)) THEN
    RETURN jsonb_build_object('code','VALIDATION_FAILED');
  END IF;
  -- Use the same buyer lock as the original CartService. Lock session/grant
  -- until commit so concurrent logout/revocation cannot invalidate the write mid-transaction.
  PERFORM 1 FROM public.users u WHERE u.id=p_user AND u.status='active' FOR UPDATE OF u;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=p_user AND s.id=p_session AND s.status='active'
    AND s.expires_at>clock_timestamp() FOR SHARE OF s;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  PERFORM 1 FROM public.user_roles r WHERE r.user_id=p_user AND r.role='buyer' AND r.revoked_at IS NULL FOR SHARE OF r;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;

  IF p_quantity IS NULL THEN
    DELETE FROM public.shopper_cart_items WHERE buyer_id=p_user AND variant_id=p_variant;
    RETURN jsonb_build_object('code','OK','cart',buyer_edge.read_cart(p_user,p_session));
  END IF;

  SELECT v.stock-v.reserved,v.price_satang INTO available_stock,current_price
    FROM public.variants v JOIN public.products p ON p.id=v.product_id AND p.status='published'
    JOIN public.stores s ON s.id=p.store_id AND s.status='approved' WHERE v.id=p_variant;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','NOT_FOUND'); END IF;
  IF available_stock<p_quantity THEN RETURN jsonb_build_object('code','INSUFFICIENT_STOCK'); END IF;
  IF current_price<0 OR current_price::numeric*p_quantity>9007199254740991 THEN
    RETURN jsonb_build_object('code','VALIDATION_FAILED');
  END IF;
  SELECT count(*)::integer,coalesce(bool_or(variant_id=p_variant),false)
    INTO cart_lines,same_variant FROM public.shopper_cart_items WHERE buyer_id=p_user;
  IF NOT same_variant AND cart_lines>=100 THEN RETURN jsonb_build_object('code','CONFLICT'); END IF;

  BEGIN
    INSERT INTO public.shopper_cart_items(buyer_id,variant_id,quantity) VALUES(p_user,p_variant,p_quantity)
      ON CONFLICT (buyer_id,variant_id) DO UPDATE SET quantity=EXCLUDED.quantity,updated_at=now()
      WHERE shopper_cart_items.quantity IS DISTINCT FROM EXCLUDED.quantity;
    new_view=buyer_edge.read_cart(p_user,p_session);
    IF new_view IS NULL OR new_view->>'subtotalSatang' IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='P5101', MESSAGE='cart checkout invariant';
    END IF;
  EXCEPTION WHEN SQLSTATE 'P5101' THEN
    -- The nested transaction rolls back the rejected change, retaining prior cart contents.
    RETURN jsonb_build_object('code','CONFLICT');
  END;
  RETURN jsonb_build_object('code','OK','cart',new_view);
END;
$$;
REVOKE ALL ON FUNCTION buyer_edge.write_cart(uuid,uuid,uuid,integer) FROM PUBLIC;
COMMIT;
