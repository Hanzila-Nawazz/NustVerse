-- Local acceptance only. No persistent fixtures or permission changes.
BEGIN;
-- Match hosted Supabase even when the historical grant succeeded locally.
REVOKE USAGE ON SCHEMA auth FROM nustverse_api, nustverse_scanner, nustverse_notification, nustverse_content_check;
DO $$
DECLARE name text;
BEGIN
    FOREACH name IN ARRAY ARRAY['nustverse_api','nustverse_scanner','nustverse_notification','nustverse_content_check'] LOOP
        IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=name AND rolcanlogin AND NOT rolsuper
            AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolreplication AND NOT rolbypassrls AND NOT rolinherit) THEN
            RAISE EXCEPTION 'Unsafe runtime role: %',name;
        END IF;
        IF has_schema_privilege(name,'public','CREATE') OR has_schema_privilege(name,'app_private','CREATE')
            OR has_table_privilege(name,'public.audit_log','UPDATE')
            OR has_table_privilege(name,'public.audit_log','DELETE')
            OR has_schema_privilege(name,'auth','USAGE')
            OR has_table_privilege(name,'auth.users','SELECT')
            OR has_any_column_privilege(name,'auth.users','UPDATE') THEN
            RAISE EXCEPTION 'Unsafe runtime grants: %',name;
        END IF;
    END LOOP;
    IF has_any_column_privilege('nustverse_scanner','public.profiles','SELECT')
        OR has_any_column_privilege('nustverse_scanner','public.user_roles','INSERT')
        OR has_any_column_privilege('nustverse_notification','public.resources','UPDATE')
        OR has_column_privilege('nustverse_notification','public.event_outbox','payload','UPDATE')
        OR has_column_privilege('nustverse_api','public.resource_files','antivirus_result','UPDATE')
        OR has_column_privilege('nustverse_api','public.resource_revisions','check_status','UPDATE') THEN
        RAISE EXCEPTION 'Cross-process privileges escaped';
    END IF;
    IF NOT has_function_privilege('nustverse_api','app_private.auth_user(uuid)','EXECUTE')
        OR NOT has_function_privilege('nustverse_notification','app_private.auth_user(uuid)','EXECUTE')
        OR NOT has_column_privilege('nustverse_scanner','public.resources','status','UPDATE') THEN
        RAISE EXCEPTION 'Required runtime grants missing';
    END IF;
    FOREACH name IN ARRAY ARRAY['anon','authenticated','service_role','supabase_auth_admin','nustverse_scanner','nustverse_content_check'] LOOP
        IF has_function_privilege(name,'app_private.auth_user(uuid)','EXECUTE') THEN
            RAISE EXCEPTION 'Unexpected Auth lookup access: %',name;
        END IF;
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p
        WHERE p.oid='app_private.auth_user(uuid)'::regprocedure
          AND p.proowner='postgres'::regrole AND p.prosecdef AND p.proconfig=ARRAY['search_path=""']) THEN
        RAISE EXCEPTION 'Unsafe Auth lookup definition';
    END IF;
    IF EXISTS(SELECT 1 FROM information_schema.role_table_grants WHERE grantee IN ('anon','authenticated','service_role') AND table_schema='public') THEN
        RAISE EXCEPTION 'Browser table grants must remain closed';
    END IF;
END;
$$;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
    ('ffffffff-1111-4111-8111-111111111111','runtime-visibility@example.test',now()),
    ('ffffffff-1111-4111-8111-222222222222','runtime-unconfirmed@example.test',NULL);
SET LOCAL ROLE nustverse_api;
SELECT app_private.is_allowed_registration_email('local@example.test');
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_private.auth_user('ffffffff-1111-4111-8111-111111111111') u
        WHERE u.id='ffffffff-1111-4111-8111-111111111111' AND u.email='runtime-visibility@example.test' AND u.email_confirmed_at IS NOT NULL)
        OR NOT EXISTS (SELECT 1 FROM app_private.auth_user('ffffffff-1111-4111-8111-222222222222') u WHERE u.email_confirmed_at IS NULL)
        OR EXISTS (SELECT 1 FROM app_private.auth_user('ffffffff-1111-4111-8111-333333333333'))
        OR EXISTS (SELECT 1 FROM app_private.auth_user(NULL)) THEN
        RAISE EXCEPTION 'Incorrect runtime identity projection';
    END IF;
    BEGIN EXECUTE 'SELECT id,email,email_confirmed_at FROM auth.users'; RAISE EXCEPTION 'Direct Auth read allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE 'CREATE TABLE public.nustverse_denial_test(id integer)'; RAISE EXCEPTION 'DDL allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE 'UPDATE public.audit_log SET reason=''tamper'' WHERE false'; RAISE EXCEPTION 'Audit mutable';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
RESET ROLE;
SET LOCAL ROLE nustverse_scanner;
SELECT id FROM public.file_check_jobs LIMIT 0;
DO $$ BEGIN
    BEGIN EXECUTE 'SELECT id FROM auth.users'; RAISE EXCEPTION 'Scanner Auth access allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN PERFORM app_private.auth_user('ffffffff-1111-4111-8111-111111111111'); RAISE EXCEPTION 'Scanner Auth lookup allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE 'UPDATE public.profiles SET display_name=''tamper'' WHERE false'; RAISE EXCEPTION 'Scanner profile writes allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
RESET ROLE;
SET LOCAL ROLE nustverse_notification;
SELECT id FROM public.event_outbox LIMIT 0;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM app_private.auth_user('ffffffff-1111-4111-8111-111111111111') u
        WHERE u.email='runtime-visibility@example.test' AND u.email_confirmed_at IS NOT NULL) THEN
        RAISE EXCEPTION 'Auth lookup hid delivery recipient';
    END IF;
    BEGIN EXECUTE 'SELECT id,email,email_confirmed_at FROM auth.users'; RAISE EXCEPTION 'Direct notification Auth read allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE 'UPDATE public.resources SET status=''published'' WHERE false'; RAISE EXCEPTION 'Notification resource writes allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE 'UPDATE public.event_outbox SET payload=''{}''::jsonb WHERE false'; RAISE EXCEPTION 'Notification payload writes allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END; $$;
RESET ROLE;
ROLLBACK;
