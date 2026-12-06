BEGIN;

INSERT INTO public.allowed_email_domains(domain, is_active) VALUES
    ('allowed-hook.example.test', true), ('inactive-hook.example.test', false);

SET LOCAL ROLE supabase_auth_admin;
DO $$
BEGIN
    IF public.nustverse_before_user_created('{"user":{"email":"a@ALLOWED-HOOK.example.test"}}') <> '{}'::jsonb THEN
        RAISE EXCEPTION 'Active exact domain should be allowed case-insensitively';
    END IF;
    IF public.nustverse_before_user_created('{"user":{"email":"a@sub.allowed-hook.example.test"}}') #>> '{error,http_code}' IS DISTINCT FROM '422'
        OR public.nustverse_before_user_created('{"user":{"email":"a@inactive-hook.example.test"}}') #>> '{error,http_code}' IS DISTINCT FROM '422'
        OR public.nustverse_before_user_created('{}') #>> '{error,http_code}' IS DISTINCT FROM '422' THEN
        RAISE EXCEPTION 'Hook must deny subdomains, inactive domains and missing emails';
    END IF;
END;
$$;
RESET ROLE;

DO $$
BEGIN
    IF EXISTS (
        SELECT FROM unnest(ARRAY['anon','authenticated','service_role','nustverse_api']) AS role_name
        WHERE has_function_privilege(role_name, 'public.nustverse_before_user_created(jsonb)', 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'Only Auth should have runtime execute access';
    END IF;
END;
$$;

ROLLBACK;
