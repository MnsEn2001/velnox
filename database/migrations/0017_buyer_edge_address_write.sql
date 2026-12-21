BEGIN;
CREATE FUNCTION buyer_edge.write_address(p_user uuid,p_session uuid,p_op text,p_id uuid,p_address jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
DECLARE
  v_count integer;
  v_was_default boolean;
  v_default boolean;
  v_account jsonb;
BEGIN
  IF p_op IS NULL OR p_op NOT IN ('add','update','remove')
    OR (p_op='add')<>(p_id IS NULL) OR (p_op='remove')<>(p_address IS NULL) THEN
    RETURN jsonb_build_object('code','VALIDATION_FAILED');
  END IF;
  IF p_op<>'remove' THEN
    IF jsonb_typeof(p_address) IS DISTINCT FROM 'object' THEN
      RETURN jsonb_build_object('code','VALIDATION_FAILED');
    END IF;
    IF (SELECT count(*) FROM jsonb_object_keys(p_address))<>7
      OR jsonb_typeof(p_address->'isDefault') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(p_address->'postalCode') IS DISTINCT FROM 'string'
      OR p_address->>'postalCode' !~ '^[1-9][0-9]{4}$'
      OR EXISTS (SELECT 1 FROM (VALUES ('label',40),('recipient',80),('line',180),('district',80),('province',80)) AS f(k,n)
        WHERE jsonb_typeof(p_address->f.k) IS DISTINCT FROM 'string'
          OR char_length(p_address->>f.k) NOT BETWEEN 1 AND f.n
          OR p_address->>f.k <> btrim(p_address->>f.k)
          OR (p_address->>f.k) ~ '[[:cntrl:]]') THEN
      RETURN jsonb_build_object('code','VALIDATION_FAILED');
    END IF;
  END IF;

  -- Same owner lock as Nest; maintain one default and a shared cap.
  PERFORM 1 FROM public.users u WHERE u.id=p_user AND u.status='active' FOR UPDATE OF u;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=p_user AND s.id=p_session AND s.status='active'
    AND s.expires_at>clock_timestamp() FOR SHARE OF s;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  PERFORM 1 FROM public.user_roles r WHERE r.user_id=p_user AND r.role='buyer' AND r.revoked_at IS NULL FOR SHARE OF r;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;

  IF p_op='remove' THEN
    DELETE FROM public.buyer_addresses a WHERE a.buyer_id=p_user AND a.id=p_id
      RETURNING a.is_default INTO v_was_default;
    IF NOT FOUND THEN RETURN jsonb_build_object('code','NOT_FOUND'); END IF;
    IF v_was_default THEN
      UPDATE public.buyer_addresses a SET is_default=true WHERE a.buyer_id=p_user AND a.id=(
        SELECT n.id FROM public.buyer_addresses n WHERE n.buyer_id=p_user ORDER BY n.created_at,n.id LIMIT 1);
    END IF;
  ELSE
    IF p_op='update' THEN
      SELECT a.is_default INTO v_was_default FROM public.buyer_addresses a WHERE a.buyer_id=p_user AND a.id=p_id;
      IF NOT FOUND THEN RETURN jsonb_build_object('code','NOT_FOUND'); END IF;
    ELSE
      SELECT count(*) INTO v_count FROM public.buyer_addresses a WHERE a.buyer_id=p_user;
      IF v_count>=10 THEN RETURN jsonb_build_object('code','CONFLICT'); END IF;
    END IF;
    v_default:=(p_address->>'isDefault')::boolean OR coalesce(v_count=0,false) OR coalesce(v_was_default,false);
    IF v_default THEN
      UPDATE public.buyer_addresses a SET is_default=false WHERE a.buyer_id=p_user AND a.is_default AND a.id IS DISTINCT FROM p_id;
    END IF;
    IF p_op='add' THEN
      INSERT INTO public.buyer_addresses(buyer_id,label,recipient,line,district,province,postal_code,is_default)
        VALUES(p_user,p_address->>'label',p_address->>'recipient',p_address->>'line',
          p_address->>'district',p_address->>'province',p_address->>'postalCode',v_default);
    ELSE
      UPDATE public.buyer_addresses a SET label=p_address->>'label',recipient=p_address->>'recipient',
        line=p_address->>'line',district=p_address->>'district',province=p_address->>'province',
        postal_code=p_address->>'postalCode',is_default=v_default
      WHERE a.buyer_id=p_user AND a.id=p_id;
    END IF;
  END IF;
  -- A null response rolls the mutation back (e.g. if the session expires during the transaction).
  v_account:=buyer_edge.read_account(p_user,p_session);
  IF v_account IS NULL OR NOT EXISTS (SELECT 1 FROM public.sessions s WHERE s.id=p_session AND s.expires_at>clock_timestamp()) THEN
    RAISE EXCEPTION USING ERRCODE='VX001', MESSAGE='buyer session no longer active';
  END IF;
  RETURN jsonb_build_object('code','OK','account',v_account);
EXCEPTION WHEN SQLSTATE 'VX001' THEN
  -- PostgreSQL rolls back writes from the block before handling the error.
  RETURN jsonb_build_object('code','UNAUTHENTICATED');
END;
$$;
REVOKE ALL ON FUNCTION buyer_edge.write_address(uuid,uuid,text,uuid,jsonb) FROM PUBLIC;
COMMIT;
