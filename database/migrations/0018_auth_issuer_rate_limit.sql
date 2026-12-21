BEGIN;
CREATE SCHEMA auth_private;
REVOKE ALL ON SCHEMA auth_private FROM PUBLIC;

-- Three fixed rows only. No IPs, emails, passwords, tokens, or per-client state.
CREATE TABLE auth_private.issuer_budget (
  scope text PRIMARY KEY CHECK (scope IN ('password','session','logout')),
  window_started_at timestamptz NOT NULL,
  used integer NOT NULL CHECK (used BETWEEN 0 AND 1200)
);
REVOKE ALL ON TABLE auth_private.issuer_budget FROM PUBLIC;
INSERT INTO auth_private.issuer_budget(scope,window_started_at,used) VALUES
  ('password','epoch',0),('session','epoch',0),('logout','epoch',0);

CREATE FUNCTION auth_private.take_issuer_slot(p_scope text,p_limit integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog
SET lock_timeout='750ms'
AS $$
DECLARE
  v_started timestamptz;
  v_used integer;
  v_now timestamptz;
BEGIN
  IF p_scope IS NULL OR p_scope NOT IN ('password','session','logout')
    OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1200 THEN
    RAISE EXCEPTION 'invalid issuer budget parameters' USING ERRCODE='22023';
  END IF;

  SELECT b.window_started_at,b.used INTO STRICT v_started,v_used
    FROM auth_private.issuer_budget b WHERE b.scope=p_scope FOR UPDATE OF b;
  v_now := clock_timestamp();

  IF v_now>=v_started+interval '60 seconds' THEN
    UPDATE auth_private.issuer_budget SET window_started_at=v_now,used=1 WHERE scope=p_scope;
    RETURN 0;
  END IF;

  IF v_used>=p_limit THEN
    RETURN greatest(1,least(60,ceil(extract(epoch FROM v_started+interval '60 seconds'-v_now))::integer));
  END IF;

  UPDATE auth_private.issuer_budget SET used=v_used+1 WHERE scope=p_scope;
  RETURN 0;
END;
$$;
REVOKE ALL ON FUNCTION auth_private.take_issuer_slot(text,integer) FROM PUBLIC;
COMMIT;
