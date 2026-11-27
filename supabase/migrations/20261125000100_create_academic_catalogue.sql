-- Academic catalogue: CAT1-4, CAT6, ADM1; foundations for AUTH1, PROF1-2,
-- SRCH1-2 and UPL1. CAT2 refinement approved by Hanzila: no semester grouping.
-- Run through Supabase migrations. Application access is deliberately closed
-- until the backend identity/authorization model is agreed.
BEGIN;

CREATE TABLE public.campuses 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
    city text NOT NULL CHECK (city = btrim(city) AND city <> ''),
    location text CHECK (location = btrim(location) AND location <> ''),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT campuses_code_format CHECK (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$')
);

CREATE TABLE public.schools 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    campus_id uuid NOT NULL REFERENCES public.campuses(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
    abbreviation text NOT NULL CHECK (abbreviation ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$'),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (campus_id, abbreviation)
);

CREATE TABLE public.programmes 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
    duration_years smallint NOT NULL CHECK (duration_years > 0),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX programmes_school_name_key ON public.programmes (school_id, lower(name));

CREATE TABLE public.courses 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
    code text NOT NULL CHECK (code = btrim(code) AND code ~ '^[A-Za-z0-9][A-Za-z0-9[:space:]-]*$'),
    normalized_code text GENERATED ALWAYS AS
        (upper(regexp_replace(code, '[[:space:]-]+', '', 'g'))) STORED,
    title text NOT NULL CHECK (title = btrim(title) AND title <> ''),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (school_id, normalized_code)
);

CREATE TABLE public.programme_courses 
(
    programme_id uuid NOT NULL REFERENCES public.programmes(id) ON DELETE RESTRICT,
    course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (programme_id, course_id)
);
CREATE INDEX programme_courses_course_idx ON public.programme_courses (course_id);

CREATE TABLE public.course_aliases 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
    alias text NOT NULL CHECK (alias = btrim(alias) AND alias <> ''),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX course_aliases_course_alias_key ON public.course_aliases (course_id, lower(alias));

CREATE TABLE public.instructors 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
    -- Optional public distinction for people with the same name; no private contact details.
    description text CHECK (description = btrim(description) AND description <> ''),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.instructor_schools 
(
    instructor_id uuid NOT NULL REFERENCES public.instructors(id) ON DELETE RESTRICT,
    school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (instructor_id, school_id)
);
CREATE INDEX instructor_schools_school_idx ON public.instructor_schools (school_id);

CREATE TABLE public.terms 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    season text NOT NULL CHECK (season IN ('Spring', 'Summer', 'Fall', 'Winter')),
    year smallint NOT NULL CHECK (year BETWEEN 1 AND 9999),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (year, season)
);

CREATE TABLE public.course_offerings 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
    -- NULL means the uploader is not sure; do not create fictional instructors/terms.
    term_id uuid REFERENCES public.terms(id) ON DELETE RESTRICT,
    instructor_id uuid REFERENCES public.instructors(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- PostgreSQL 15+: unknown values also participate in duplicate prevention.
    UNIQUE NULLS NOT DISTINCT (course_id, term_id, instructor_id)
);
CREATE INDEX course_offerings_term_idx ON public.course_offerings (term_id);
CREATE INDEX course_offerings_instructor_idx ON public.course_offerings (instructor_id);

CREATE TABLE public.allowed_email_domains 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    domain text NOT NULL UNIQUE,
    -- Optional catalogue association, not proof of a student's school or role.
    school_id uuid REFERENCES public.schools(id) ON DELETE RESTRICT,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT allowed_email_domains_format CHECK (
        length(domain) <= 253
        AND domain = lower(domain)
        AND domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'
    )
);
CREATE INDEX allowed_email_domains_school_idx ON public.allowed_email_domains (school_id);

CREATE TABLE public.resource_types 
(
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
    description text CHECK (description = btrim(description) AND description <> ''),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX resource_types_name_key ON public.resource_types (lower(name));

COMMENT ON TABLE public.programme_courses IS 'Programme membership only; no recommended semester or teaching batch.';
COMMENT ON TABLE public.course_offerings IS 'Course + term + instructor, shared across linked programmes. NULL term/instructor displays as Not sure.';
COMMENT ON TABLE public.allowed_email_domains IS 'Exact allowed domains. Auth signup enforcement will be implemented separately.';
COMMENT ON TABLE public.resource_types IS 'Admin-managed classifications, independent of file formats. Deactivate rather than delete types in use.';

-- Supabase can grant public-schema access by default. Revoke it explicitly.
-- No user-facing RLS policies are defined until roles and the connection model
-- are approved. Service credentials must not be treated as user authorization.
DO $catalogue_access$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'campuses', 'schools', 'programmes', 'courses', 'programme_courses',
        'course_aliases', 'instructors', 'instructor_schools', 'terms',
        'course_offerings', 'allowed_email_domains', 'resource_types'
    ] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role', table_name);
    END LOOP;
END;
$catalogue_access$;

COMMIT;
