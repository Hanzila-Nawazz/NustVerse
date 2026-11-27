-- AUTH5, PROF1-6, MOD1, ADM2. Passwords/email verification remain in auth.users.
BEGIN;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA app_private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE FUNCTION app_private.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TABLE public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
    display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 120),
    -- Derive school and campus via programme; do not store inconsistent duplicates.
    programme_id uuid REFERENCES public.programmes(id) ON DELETE RESTRICT,
    admission_year smallint CHECK (admission_year BETWEEN 1900 AND 9999),
    section text CHECK (length(section) BETWEEN 1 AND 30),
    residence text CHECK (residence IN ('hostellite', 'day_scholar')),
    show_section boolean NOT NULL DEFAULT false,
    show_residence boolean NOT NULL DEFAULT false,
    batch_self_changes smallint NOT NULL DEFAULT 0 CHECK (batch_self_changes BETWEEN 0 AND 1),
    suspended_at timestamptz,
    suspension_reason text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((suspended_at IS NULL AND suspension_reason IS NULL)
        OR (suspended_at IS NOT NULL AND length(btrim(suspension_reason)) > 0))
);
CREATE INDEX profiles_programme_idx ON public.profiles(programme_id, admission_year);
CREATE TRIGGER profiles_touch BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.touch_updated_at();

CREATE TABLE public.roles (
    code text PRIMARY KEY CHECK (code IN ('student', 'moderator', 'administrator')),
    description text NOT NULL
);
INSERT INTO public.roles VALUES
    ('student', 'Default account role'),
    ('moderator', 'Reviews resources within assigned programme scope'),
    ('administrator', 'Manages catalogue, roles and final moderation decisions');

CREATE TABLE public.user_roles (
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role_code text NOT NULL REFERENCES public.roles(code) ON DELETE RESTRICT,
    granted_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
    granted_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_code)
);

CREATE FUNCTION app_private.assign_student_role() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    INSERT INTO public.user_roles(user_id, role_code) VALUES (NEW.id, 'student');
    RETURN NEW;
END;
$$;
CREATE TRIGGER profiles_student_role AFTER INSERT ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.assign_student_role();

CREATE TABLE public.moderator_scopes (
    user_id uuid NOT NULL,
    role_code text NOT NULL DEFAULT 'moderator' CHECK (role_code = 'moderator'),
    programme_id uuid NOT NULL REFERENCES public.programmes(id) ON DELETE RESTRICT,
    admission_year smallint NOT NULL CHECK (admission_year BETWEEN 1900 AND 9999),
    assigned_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, programme_id, admission_year),
    FOREIGN KEY (user_id, role_code) REFERENCES public.user_roles(user_id, role_code) ON DELETE CASCADE
);
CREATE INDEX moderator_scopes_programme_idx ON public.moderator_scopes(programme_id);

CREATE TABLE public.batch_change_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    requested_year smallint NOT NULL CHECK (requested_year BETWEEN 1900 AND 9999),
    reason text NOT NULL CHECK (length(btrim(reason)) > 0),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
    review_reason text,
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
        OR (status <> 'pending' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
            AND review_reason IS NOT NULL AND length(btrim(review_reason)) > 0))
);
CREATE UNIQUE INDEX batch_change_requests_pending_key ON public.batch_change_requests(user_id) WHERE status = 'pending';

CREATE TABLE public.platform_settings (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    academic_year_start_month smallint NOT NULL DEFAULT 9 CHECK (academic_year_start_month BETWEEN 1 AND 12),
    upload_timezone text NOT NULL DEFAULT 'Asia/Karachi',
    daily_upload_limit integer NOT NULL DEFAULT 15 CHECK (daily_upload_limit > 0),
    report_hide_threshold integer NOT NULL DEFAULT 3 CHECK (report_hide_threshold > 0),
    moderation_escalation_hours integer NOT NULL DEFAULT 72 CHECK (moderation_escalation_hours > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.platform_settings DEFAULT VALUES;

CREATE FUNCTION app_private.is_active_student(user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id = p.id
        WHERE p.id = user_id AND p.suspended_at IS NULL AND u.email_confirmed_at IS NOT NULL
          AND p.programme_id IS NOT NULL AND p.admission_year IS NOT NULL
    );
$$;

CREATE FUNCTION app_private.has_role(user_id uuid, role_code text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT app_private.is_active_student(user_id)
       AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = $1 AND r.role_code = $2);
$$;

-- Connection identity is supplied only by the trusted backend after JWT verification.
-- No application role can execute this helper or write these tables yet.
CREATE FUNCTION app_private.change_own_batch(actor_id uuid, new_year smallint) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE p public.profiles;
BEGIN
    SELECT * INTO STRICT p FROM public.profiles WHERE id = actor_id FOR UPDATE;
    IF NOT app_private.is_active_student(actor_id) THEN RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE='42501'; END IF;
    IF p.admission_year = new_year THEN RETURN; END IF;
    IF p.batch_self_changes >= 1 THEN RAISE EXCEPTION 'Further batch changes require administrator approval'; END IF;
    UPDATE public.profiles SET admission_year = new_year, batch_self_changes = batch_self_changes + 1 WHERE id = actor_id;
END;
$$;

CREATE VIEW public.profile_directory WITH (security_invoker = true) AS
SELECT p.id, p.display_name, p.programme_id, g.school_id, s.campus_id, p.admission_year,
       CASE WHEN p.show_section THEN p.section END AS section,
       CASE WHEN p.show_residence THEN p.residence END AS residence,
       CASE WHEN p.admission_year IS NULL OR p.programme_id IS NULL THEN NULL
            WHEN y.study_year > g.duration_years THEN 'Alumni'
            WHEN y.study_year = g.duration_years THEN 'Senior (OG)'
            WHEN y.study_year <= 1 THEN 'Freshie'
            WHEN y.study_year = 2 THEN 'Sophomore'
            WHEN y.study_year = 3 THEN 'Junior'
            ELSE 'Year ' || y.study_year END AS year_tag
FROM public.profiles p
LEFT JOIN public.programmes g ON g.id = p.programme_id
LEFT JOIN public.schools s ON s.id = g.school_id
CROSS JOIN public.platform_settings cfg
CROSS JOIN LATERAL (
    SELECT extract(year FROM timezone(cfg.upload_timezone, now()))::integer
      - CASE WHEN extract(month FROM timezone(cfg.upload_timezone, now())) < cfg.academic_year_start_month THEN 1 ELSE 0 END
      - p.admission_year + 1 AS study_year
) y;

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['profiles','roles','user_roles','moderator_scopes','batch_change_requests','platform_settings'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role', t);
    END LOOP;
END $$;
REVOKE ALL ON public.profile_directory FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
