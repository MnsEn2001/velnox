BEGIN;
CREATE FUNCTION buyer_edge.write_profile(p_user uuid,p_session uuid,p_name text,p_avatar text,p_cover text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $$
BEGIN
  IF p_name IS NULL OR p_name<>btrim(p_name) OR char_length(p_name) NOT BETWEEN 1 AND 80
    OR p_name ~ '[[:cntrl:]]' OR p_avatar IS NULL OR p_avatar NOT IN ('initials','leaf','sun','wave')
    OR p_cover IS NULL OR p_cover NOT IN ('ink','forest','sand','sky') THEN
    RETURN jsonb_build_object('code','VALIDATION_FAILED');
  END IF;
  PERFORM 1 FROM public.users u WHERE u.id=p_user AND u.status='active' FOR UPDATE OF u;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  PERFORM 1 FROM public.sessions s WHERE s.user_id=p_user AND s.id=p_session AND s.status='active'
    AND s.expires_at>clock_timestamp() FOR SHARE OF s;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  PERFORM 1 FROM public.user_roles r WHERE r.user_id=p_user AND r.role='buyer' AND r.revoked_at IS NULL FOR SHARE OF r;
  IF NOT FOUND THEN RETURN jsonb_build_object('code','UNAUTHENTICATED'); END IF;
  UPDATE public.users SET display_name=p_name WHERE id=p_user;
  INSERT INTO public.buyer_preferences(buyer_id,avatar_style,cover_style) VALUES(p_user,p_avatar,p_cover)
  ON CONFLICT(buyer_id) DO UPDATE SET avatar_style=EXCLUDED.avatar_style,cover_style=EXCLUDED.cover_style,updated_at=clock_timestamp()
  WHERE public.buyer_preferences.avatar_style IS DISTINCT FROM EXCLUDED.avatar_style
     OR public.buyer_preferences.cover_style IS DISTINCT FROM EXCLUDED.cover_style;
  RETURN jsonb_build_object('code','OK','account',buyer_edge.read_account(p_user,p_session));
END;
$$;
REVOKE ALL ON FUNCTION buyer_edge.write_profile(uuid,uuid,text,text,text) FROM PUBLIC;
COMMIT;
