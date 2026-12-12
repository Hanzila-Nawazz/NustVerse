-- One student may sign in with a school address and the student.nust.edu.pk address. Each address has
-- its own sign-in; these helpers find the single NustVerse account behind them.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.student_addresses(address text)
RETURNS text[] LANGUAGE sql STABLE STRICT SECURITY INVOKER SET search_path = '' AS $$
    -- name.<programme letters><2-digit year><school abbreviation>, the same pattern as lib/student-email.ts.
    WITH typed AS (
        SELECT lower(address) AS email, split_part(lower(address), '@', 1) AS local, split_part(lower(address), '@', 2) AS domain,
            substring(split_part(lower(address), '@', 1) FROM '^[a-z][a-z0-9_-]*(?:\.[a-z0-9_-]+)*\.[a-z]{2,}[0-9]{2}([a-z][a-z0-9]*)$') AS suffix
    ), school AS (
        -- Abbreviations are unique per campus only; more than one match proves nothing.
        SELECT (array_agg(s.id))[1] AS id FROM public.schools s, typed WHERE lower(s.abbreviation) = typed.suffix HAVING count(*) = 1
    ), addresses AS (
        SELECT typed.local || '@' || d.domain AS email, d.domain = typed.domain AS own
        FROM typed, school, public.allowed_email_domains d
        WHERE d.is_active AND (d.domain = 'student.nust.edu.pk' OR d.school_id = school.id)
    )
    SELECT CASE WHEN EXISTS (SELECT 1 FROM addresses WHERE own)
        THEN ARRAY(SELECT a.email FROM addresses a ORDER BY a.own DESC, a.email)
        ELSE ARRAY[typed.email] END FROM typed;
$$;

-- The account to open for a verified address: its own profile first, otherwise the oldest profile of the
-- same student. Only verified addresses count.
CREATE OR REPLACE FUNCTION app_private.student_account(address text)
RETURNS uuid LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' AS $$
    SELECT p.id FROM auth.users u
    JOIN public.profiles p ON p.id = u.id
    CROSS JOIN LATERAL app_private.auth_user(u.id) verified
    WHERE u.email = ANY(app_private.student_addresses(address)) AND verified.email_confirmed_at IS NOT NULL
    ORDER BY u.email = lower(address) DESC, p.created_at, p.id
    LIMIT 1;
$$;
ALTER FUNCTION app_private.student_account(text) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.student_addresses(text), app_private.student_account(text)
    FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app_private.student_addresses(text), app_private.student_account(text) TO nustverse_api;
COMMIT;
