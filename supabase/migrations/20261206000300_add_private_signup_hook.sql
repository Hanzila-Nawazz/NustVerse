-- Keep hosted Auth signup enforcement inside PostgreSQL so no callback needs public ingress.
BEGIN;

CREATE FUNCTION public.nustverse_before_user_created(event jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT CASE WHEN app_private.is_allowed_registration_email(event #>> '{user,email}') THEN
        '{}'::jsonb
    ELSE
        '{"error":{"http_code":422,"message":"Email domain is not allowed"}}'::jsonb
    END;
$$;

REVOKE ALL ON FUNCTION public.nustverse_before_user_created(jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.nustverse_before_user_created(jsonb) TO supabase_auth_admin;

COMMIT;
