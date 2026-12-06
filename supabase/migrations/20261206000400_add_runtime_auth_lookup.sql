-- Keep runtime identity reads independent of grants on the managed auth schema.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.auth_user(user_id uuid)
RETURNS TABLE(id uuid, email text, email_confirmed_at timestamptz)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' ROWS 1 AS $$
    SELECT u.id, u.email::text, u.email_confirmed_at
    FROM auth.users u
    WHERE u.id = user_id;
$$;

ALTER FUNCTION app_private.auth_user(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.auth_user(uuid)
    FROM PUBLIC, anon, authenticated, service_role, nustverse_scanner, nustverse_content_check, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app_private.auth_user(uuid) TO nustverse_api, nustverse_notification;

CREATE OR REPLACE FUNCTION app_private.is_active_student(user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        CROSS JOIN LATERAL app_private.auth_user(p.id) u
        WHERE p.id = user_id AND p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL
          AND p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL
    );
$$;

COMMIT;
