BEGIN;

-- Authorization only. The media role does not read account properties or address data.
CREATE FUNCTION buyer_edge.can_access_private_media(p_user uuid,p_session uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $$
  SELECT buyer_edge.active_buyer(p_user,p_session);
$$;
REVOKE ALL ON FUNCTION buyer_edge.can_access_private_media(uuid,uuid) FROM PUBLIC;
COMMIT;
