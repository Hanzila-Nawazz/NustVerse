BEGIN;

DO $$
DECLARE
    actor uuid := gen_random_uuid();
    other_actor uuid := gen_random_uuid();
    session_id uuid := gen_random_uuid();
BEGIN
    INSERT INTO public.allowed_email_domains(domain) VALUES ('email-policy.test');
    -- The official Auth schema and the lightweight test schema share these columns.
    INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
        (actor,'actor@email-policy.test',now()), (other_actor,'other@email-policy.test',now());
    INSERT INTO auth.sessions(id,user_id,not_after) VALUES (session_id,actor,now()+interval '5 minutes');

    SET LOCAL ROLE nustverse_api;
    ASSERT app_private.auth_session_active(actor,session_id);
    ASSERT NOT app_private.auth_session_active(other_actor,session_id);
    PERFORM app_private.assert_email_change(actor,'pending@email-policy.test');
    RESET ROLE;

    BEGIN
        UPDATE auth.users SET email_change='pending@outside-email-policy.test' WHERE id=actor;
        RAISE EXCEPTION 'Expected pending domain rejection';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE auth.users SET email_change='pending@email-policy.test' WHERE id=actor;
    UPDATE public.allowed_email_domains SET is_active=false WHERE domain='email-policy.test';
    BEGIN
        UPDATE auth.users SET email=email_change,email_change='' WHERE id=actor;
        RAISE EXCEPTION 'Expected final domain recheck to reject';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    ASSERT (SELECT email='actor@email-policy.test' FROM auth.users WHERE id=actor);

    UPDATE auth.sessions SET not_after=now()-interval '5 minutes' WHERE id=session_id;
    ASSERT NOT app_private.auth_session_active(actor,session_id);
    DELETE FROM auth.sessions WHERE id=session_id;
    ASSERT NOT app_private.auth_session_active(actor,session_id);

    ASSERT NOT has_function_privilege('anon','app_private.assert_email_change(uuid,text)','EXECUTE');
    ASSERT NOT has_function_privilege('authenticated','app_private.auth_session_active(uuid,uuid)','EXECUTE');
END;
$$;

ROLLBACK;
