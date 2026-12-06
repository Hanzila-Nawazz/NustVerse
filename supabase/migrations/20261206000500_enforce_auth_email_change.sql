BEGIN;

CREATE FUNCTION app_private.assert_email_change(actor uuid, address text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE target_domain text := lower(split_part(address, '@', 2));
BEGIN
    IF NOT app_private.is_allowed_registration_email(address) THEN
        RAISE EXCEPTION 'Email domain is not allowed'
            USING ERRCODE = '23514', CONSTRAINT = 'auth_email_change_allowed_domain';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.profiles p
        JOIN public.programmes g ON g.id = p.programme_id
        JOIN public.allowed_email_domains d ON d.domain = target_domain
        WHERE p.id = actor AND d.school_id <> g.school_id AND NOT EXISTS (
            SELECT 1 FROM public.school_change_overrides o
            WHERE o.user_id = actor AND o.email_domain = target_domain AND o.school_id = g.school_id
        )
    ) THEN
        RAISE EXCEPTION 'School is locked to the new email domain'
            USING ERRCODE = '23514', CONSTRAINT = 'profiles_email_domain_school_lock';
    END IF;
END;
$$;

CREATE FUNCTION app_private.enforce_auth_email_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NEW.email_change IS DISTINCT FROM OLD.email_change AND nullif(NEW.email_change, '') IS NOT NULL THEN
        PERFORM app_private.assert_email_change(NEW.id, NEW.email_change);
    END IF;
    IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL THEN
        PERFORM app_private.assert_email_change(NEW.id, NEW.email);
    END IF;
    RETURN NEW;
END;
$$;

-- The existing Auth statement trigger acquires the academic identity lock when the
-- active address is adopted. Acquire the same lock for pending address changes.
CREATE TRIGGER auth_pending_email_school_lock_statement BEFORE UPDATE OF email_change ON auth.users
FOR EACH STATEMENT EXECUTE FUNCTION app_private.lock_academic_identity();

CREATE TRIGGER auth_email_change_policy BEFORE UPDATE OF email_change, email ON auth.users
FOR EACH ROW EXECUTE FUNCTION app_private.enforce_auth_email_change();

-- GoTrue revokes peers during a password update. Check the live session so old
-- access JWTs stop authorizing API calls even before their signature expires.
CREATE FUNCTION app_private.auth_session_active(actor uuid, session_id uuid) RETURNS boolean
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM auth.sessions s
        WHERE s.id = session_id AND s.user_id = actor
          AND (s.not_after IS NULL OR s.not_after > statement_timestamp())
    );
$$;

ALTER FUNCTION app_private.assert_email_change(uuid, text) OWNER TO postgres;
ALTER FUNCTION app_private.enforce_auth_email_change() OWNER TO postgres;
ALTER FUNCTION app_private.auth_session_active(uuid, uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.assert_email_change(uuid, text), app_private.enforce_auth_email_change(),
    app_private.auth_session_active(uuid, uuid)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.assert_email_change(uuid, text),
    app_private.auth_session_active(uuid, uuid) TO nustverse_api;

COMMIT;
