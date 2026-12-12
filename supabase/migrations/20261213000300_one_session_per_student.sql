-- One browser at a time: a new sign-in ends the student's older sessions, on either of their addresses.
BEGIN;
CREATE FUNCTION app_private.end_other_sessions(current_session uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE mine record; ended integer;
BEGIN
    SELECT s.id, s.user_id, coalesce(s.created_at, '-infinity') AS created_at, u.email::text AS email,
        app_private.student_account(u.email::text) AS account
    INTO mine FROM auth.sessions s JOIN auth.users u ON u.id = s.user_id WHERE s.id = current_session;
    IF NOT FOUND THEN RETURN 0; END IF;
    -- Only older sessions end. Two sign-ins at the same moment then leave the newer one, not neither.
    DELETE FROM auth.sessions s USING auth.users u
    WHERE u.id = s.user_id
      AND (coalesce(s.created_at, '-infinity'), s.id) < (mine.created_at, mine.id)
      AND (s.user_id = mine.user_id
        OR (u.email = ANY(app_private.student_addresses(mine.email))
            AND app_private.student_account(u.email::text) = mine.account));
    GET DIAGNOSTICS ended = ROW_COUNT;
    RETURN ended;
END;
$$;
ALTER FUNCTION app_private.end_other_sessions(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.end_other_sessions(uuid)
    FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app_private.end_other_sessions(uuid) TO nustverse_api;
COMMIT;
