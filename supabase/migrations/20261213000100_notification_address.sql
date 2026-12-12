-- A student can choose which of their NUST addresses receives email. Without a choice, email goes to the
-- address the account was created with.
BEGIN;
ALTER TABLE public.notification_preferences ADD COLUMN email_to text;
GRANT UPDATE (email_to) ON public.notification_preferences TO nustverse_api;

-- Every address that belongs to the account's student, the account's own address first.
CREATE FUNCTION app_private.account_addresses(account uuid)
RETURNS TABLE(email text, verified boolean) LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' AS $$
    SELECT a.address, EXISTS (SELECT 1 FROM auth.users o WHERE o.email = a.address AND o.email_confirmed_at IS NOT NULL)
    FROM auth.users u
    CROSS JOIN LATERAL unnest(app_private.student_addresses(u.email::text)) WITH ORDINALITY a(address, position)
    WHERE u.id = account
    ORDER BY a.position;
$$;

-- Only a verified address receives email. A choice that stops qualifying, such as a retired domain, falls back
-- to the own address.
CREATE FUNCTION app_private.notification_email(account uuid)
RETURNS text LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' AS $$
    SELECT coalesce(
        (SELECT a.email FROM public.notification_preferences np
            JOIN app_private.account_addresses(account) a ON a.email = np.email_to AND a.verified
            WHERE np.user_id = account),
        u.email::text)
    FROM auth.users u WHERE u.id = account;
$$;

ALTER FUNCTION app_private.account_addresses(uuid) OWNER TO postgres;
ALTER FUNCTION app_private.notification_email(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.account_addresses(uuid), app_private.notification_email(uuid)
    FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app_private.account_addresses(uuid) TO nustverse_api;
GRANT EXECUTE ON FUNCTION app_private.notification_email(uuid) TO nustverse_api, nustverse_notification;
COMMIT;
