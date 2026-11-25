-- Synthetic integration checks; no real students, instructors, or domains.
-- Execute with psql -v ON_ERROR_STOP=1 after the catalogue migration.
-- All fixtures and test helpers are rolled back.
BEGIN;

CREATE FUNCTION pg_temp.expect_error(command text, expected_state text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE command;
    EXCEPTION WHEN OTHERS THEN
        IF SQLSTATE = expected_state THEN
            RETURN;
        END IF;
        RAISE;
    END;
    RAISE EXCEPTION 'Expected SQLSTATE %, but command succeeded: %', expected_state, command;
END;
$$;

DO $checks$
DECLARE
    campus uuid;
    school_a uuid;
    school_b uuid;
    programme_a uuid;
    programme_b uuid;
    course uuid;
    teacher_a uuid;
    teacher_b uuid;
    term_a uuid;
    term_b uuid;
    type_id uuid;
    table_name text;
    role_name text;
BEGIN
    INSERT INTO public.campuses (code, name, city, location)
    VALUES ('TEST-CAMPUS', 'Synthetic campus', 'Test city', 'Test address') RETURNING id INTO campus;
    INSERT INTO public.schools (campus_id, name, abbreviation)
    VALUES (campus, 'Synthetic computing school', 'TEST-CS') RETURNING id INTO school_a;
    INSERT INTO public.schools (campus_id, name, abbreviation)
    VALUES (campus, 'Synthetic engineering school', 'TEST-ENG') RETURNING id INTO school_b;
    INSERT INTO public.programmes (school_id, name, duration_years)
    VALUES (school_a, 'Synthetic SE', 4) RETURNING id INTO programme_a;
    INSERT INTO public.programmes (school_id, name, duration_years)
    VALUES (school_a, 'Synthetic EE', 4) RETURNING id INTO programme_b;
    INSERT INTO public.courses (school_id, code, title)
    VALUES (school_a, 'CS 330', 'Synthetic shared course') RETURNING id INTO course;
    INSERT INTO public.programme_courses (programme_id, course_id)
    VALUES (programme_a, course), (programme_b, course);
    IF (SELECT count(*) FROM public.programme_courses WHERE course_id = course) <> 2 THEN
        RAISE EXCEPTION 'Shared course links failed';
    END IF;
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.programme_courses VALUES (%L, %L, now())', programme_a, course), '23505');
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.courses (school_id, code, title) VALUES (%L, ''cs-330'', ''Duplicate'')', school_a), '23505');
    -- Same code at another school is a separate course.
    INSERT INTO public.courses (school_id, code, title) VALUES (school_b, 'cs-330', 'Different school course');
    IF (SELECT normalized_code FROM public.courses WHERE id = course) <> 'CS330' THEN
        RAISE EXCEPTION 'Course normalization failed';
    END IF;
    INSERT INTO public.course_aliases (course_id, alias) VALUES (course, 'OS');
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.course_aliases (course_id, alias) VALUES (%L, ''os'')', course), '23505');

    -- Identical names do not imply identical people.
    INSERT INTO public.instructors (name) VALUES ('Synthetic instructor') RETURNING id INTO teacher_a;
    INSERT INTO public.instructors (name) VALUES ('Synthetic instructor') RETURNING id INTO teacher_b;
    INSERT INTO public.instructor_schools (instructor_id, school_id)
    VALUES (teacher_a, school_a), (teacher_a, school_b), (teacher_b, school_a);
    INSERT INTO public.terms (season, year) VALUES ('Fall', 2026) RETURNING id INTO term_a;
    INSERT INTO public.terms (season, year) VALUES ('Fall', 2025) RETURNING id INTO term_b;
    INSERT INTO public.course_offerings (course_id, term_id, instructor_id)
    VALUES (course, term_a, teacher_a), (course, term_a, teacher_b), (course, term_b, teacher_a),
           (course, NULL, teacher_a), (course, term_a, NULL), (course, NULL, NULL);
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.course_offerings (course_id, term_id, instructor_id) VALUES (%L, %L, %L)',
        course, term_a, teacher_a), '23505');
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.course_offerings (course_id, instructor_id) VALUES (%L, %L)', course, teacher_a), '23505');
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.course_offerings (course_id, term_id) VALUES (%L, %L)', course, term_a), '23505');
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.course_offerings (course_id) VALUES (%L)', course), '23505');
    PERFORM pg_temp.expect_error(format('DELETE FROM public.courses WHERE id = %L', course), '23503');
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.course_offerings (course_id) VALUES (gen_random_uuid())', '23503');
    PERFORM pg_temp.expect_error(format(
        'INSERT INTO public.programmes (school_id, name, duration_years) VALUES (%L, ''Invalid'', 0)', school_a), '23514');
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.campuses (code, name, city) VALUES (''INVALID'', ''   '', ''Test'')', '23514');
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.campuses (code, name, city) VALUES (''TEST-CAMPUS'', ''Duplicate'', ''Test'')', '23505');
    PERFORM pg_temp.expect_error('INSERT INTO public.terms (season, year) VALUES (''Fall'', 2026)', '23505');

    INSERT INTO public.allowed_email_domains (domain, school_id) VALUES ('students.example.test', school_a);
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.allowed_email_domains (domain) VALUES (''students.example.test'')', '23505');
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.allowed_email_domains (domain) VALUES (''*.example.test'')', '23514');
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.allowed_email_domains (domain) VALUES (''user@example.test'')', '23514');
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.allowed_email_domains (domain) VALUES (''EXAMPLE.TEST'')', '23514');

    INSERT INTO public.resource_types (name) VALUES ('Synthetic Notes') RETURNING id INTO type_id;
    PERFORM pg_temp.expect_error(
        'INSERT INTO public.resource_types (name) VALUES (''synthetic notes'')', '23505');
    UPDATE public.resource_types SET is_active = false WHERE id = type_id;
    IF NOT EXISTS (SELECT 1 FROM public.resource_types WHERE id = type_id AND NOT is_active) THEN
        RAISE EXCEPTION 'Type deactivation must preserve the record';
    END IF;

    FOREACH table_name IN ARRAY ARRAY[
        'campuses', 'schools', 'programmes', 'courses', 'programme_courses',
        'course_aliases', 'instructors', 'instructor_schools', 'terms',
        'course_offerings', 'allowed_email_domains', 'resource_types'
    ] LOOP
        IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = format('public.%I', table_name)::regclass) THEN
            RAISE EXCEPTION 'RLS disabled on %', table_name;
        END IF;
        FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
            IF has_table_privilege(role_name, format('public.%I', table_name), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
                RAISE EXCEPTION 'Unexpected access for % on %', role_name, table_name;
            END IF;
        END LOOP;
    END LOOP;
END;
$checks$;

SET LOCAL ROLE anon;
DO $$ BEGIN
    BEGIN
        PERFORM 1 FROM public.campuses;
    EXCEPTION WHEN insufficient_privilege THEN
        RETURN;
    END;
    RAISE EXCEPTION 'Anonymous SELECT was unexpectedly allowed';
END $$;
RESET ROLE;

ROLLBACK;
SELECT 'PASS: academic catalogue relationships, constraints, and access boundaries' AS result;
