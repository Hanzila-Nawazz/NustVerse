-- Run as the local database owner. All synthetic rows roll back.
BEGIN;
DO $$
DECLARE
    campus uuid;
    school uuid;
    programme uuid;
    course uuid;
    offering uuid;
    resource_type uuid;
    resource uuid;
    revision uuid;
    replacement uuid;
    uploader uuid := gen_random_uuid();
    moderator uuid := gen_random_uuid();
    reporter uuid := gen_random_uuid();
    student_ids uuid[] := ARRAY[uploader, moderator, reporter];
    student_id uuid;
    submission_key uuid := gen_random_uuid();
    submission uuid;
    support_request uuid;
    option_request uuid;
    test_tag uuid;
BEGIN
    INSERT INTO public.campuses(code, name, city) VALUES ('SMOKE', 'Synthetic campus', 'Test') RETURNING id INTO campus;
    INSERT INTO public.schools(campus_id, name, abbreviation) VALUES (campus, 'Synthetic school', 'SMOKE') RETURNING id INTO school;
    INSERT INTO public.programmes(school_id, name, duration_years) VALUES (school, 'Synthetic programme', 4) RETURNING id INTO programme;
    INSERT INTO public.courses(school_id, code, title) VALUES (school, 'CS-330', 'Operating systems') RETURNING id INTO course;
    INSERT INTO public.programme_courses(programme_id, course_id) VALUES (programme, course);
    INSERT INTO public.course_offerings(course_id) VALUES (course) RETURNING id INTO offering;
    INSERT INTO public.resource_types(name) VALUES ('Synthetic handout') RETURNING id INTO resource_type;
    FOREACH student_id IN ARRAY student_ids LOOP
        INSERT INTO auth.users(id, email, email_confirmed_at) VALUES (student_id, student_id || '@example.test', now());
        INSERT INTO public.profiles(id, display_name, programme_id, admission_year)
        VALUES (student_id, 'Synthetic student', programme, 2025);
    END LOOP;
    INSERT INTO public.user_roles(user_id, role_code) VALUES (moderator, 'moderator');
    INSERT INTO public.user_roles(user_id, role_code) VALUES (moderator, 'administrator');
    INSERT INTO public.moderator_scopes(user_id, programme_id, admission_year, assigned_by)
    VALUES (moderator, programme, 2025, moderator);
    IF to_regclass('public.batch_change_requests') IS NOT NULL THEN
        RAISE EXCEPTION 'Old batch request table still exists';
    END IF;
    INSERT INTO public.support_requests(user_id, category, reason, requested_year)
    VALUES (uploader, 'batch_correction', 'Synthetic correction', 2024) RETURNING id INTO support_request;
    PERFORM app_private.review_support_request(moderator, support_request, true, 'Synthetic evidence checked');
    IF NOT EXISTS (SELECT FROM public.profiles WHERE id = uploader AND admission_year = 2024)
        OR NOT EXISTS (SELECT FROM public.audit_log WHERE entity_id = support_request AND action = 'approved') THEN
        RAISE EXCEPTION 'Batch support approval or audit failed';
    END IF;
    INSERT INTO public.support_requests(user_id, category, reason)
    VALUES (uploader, 'feedback', 'Synthetic feedback');
    INSERT INTO public.resources(uploader_id, offering_id, resource_type_id, title)
    VALUES (uploader, offering, resource_type, 'Practice paper') RETURNING id INTO resource;
    option_request := app_private.request_contribution_option(uploader, resource, 'instructor', 'Synthetic name');
    BEGIN
        PERFORM app_private.review_catalogue_request(moderator, option_request, 'rejected', ' ');
        RAISE EXCEPTION 'Reasonless decline succeeded';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    PERFORM app_private.review_catalogue_request(moderator, option_request, 'rejected', 'Already listed under full name');
    IF NOT EXISTS (SELECT FROM public.catalogue_requests WHERE id = option_request AND resource_id = resource
        AND review_reason = 'Already listed under full name' AND status = 'rejected')
        OR NOT EXISTS (SELECT FROM public.audit_log WHERE entity_id = option_request AND action = 'rejected'
            AND reason = 'Already listed under full name') THEN
        RAISE EXCEPTION 'Draft request decision or audit missing';
    END IF;
    INSERT INTO public.resource_revisions(resource_id, revision_number, content_kind, link_url, sharing_rights_confirmed_at)
    VALUES (resource, 1, 'link', 'https://example.test/paper', now()) RETURNING id INTO revision;
    UPDATE public.resources SET current_revision_id = revision WHERE id = resource;
    submission := app_private.submit_resource(uploader, resource, submission_key);
    IF submission IS DISTINCT FROM app_private.submit_resource(uploader, resource, submission_key) THEN
        RAISE EXCEPTION 'Submission retry returned a different record';
    END IF;
    UPDATE public.resource_revisions SET check_status = 'passed' WHERE id = revision;
    PERFORM app_private.queue_content_check(revision);
    PERFORM app_private.complete_content_check(
        (app_private.claim_content_check(NULL,revision)->>'id')::uuid,1,'local',0.1,NULL);
    BEGIN
        PERFORM app_private.review_resource(reporter, resource, 'published');
        RAISE EXCEPTION 'Ordinary student could publish a resource';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM app_private.review_resource(moderator, resource, 'published');
    BEGIN
        PERFORM app_private.edit_contribution(reporter, resource, 'Unauthorized edit', NULL, NULL);
        RAISE EXCEPTION 'Non-owner could edit a contribution';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    INSERT INTO public.tags(name) VALUES ('Synthetic revision tag') RETURNING id INTO test_tag;
    PERFORM app_private.edit_contribution(uploader, resource, 'Updated practice paper', 'Updated notes', ARRAY[test_tag]);
    IF NOT EXISTS (SELECT FROM public.resources WHERE id = resource AND title = 'Updated practice paper'
        AND status = 'processing' AND current_revision_id = revision)
        OR NOT EXISTS (SELECT FROM public.resource_tags WHERE resource_id = resource AND tag_id = test_tag) THEN
        RAISE EXCEPTION 'Owner metadata edit or tags failed';
    END IF;
    PERFORM app_private.complete_content_check(
        (app_private.claim_content_check(NULL,revision)->>'id')::uuid,1,'local',0.1,NULL);
    PERFORM app_private.review_resource(moderator, resource, 'published');
    IF NOT EXISTS (SELECT FROM app_private.search_resources('CS 330', reporter) s WHERE s.resource_id = resource) THEN
        RAISE EXCEPTION 'Published resource missing from normalized course-code search';
    END IF;
    INSERT INTO public.course_aliases(course_id, alias) VALUES (course, 'kernelworks');
    IF NOT EXISTS (SELECT FROM app_private.search_resources('kernelworks', reporter) s WHERE s.resource_id = resource) THEN
        RAISE EXCEPTION 'Alias edit did not refresh published search';
    END IF;
    INSERT INTO public.resource_revisions(resource_id, revision_number, content_kind, link_url, sharing_rights_confirmed_at)
    VALUES (resource, 2, 'link', 'https://example.test/revised', now()) RETURNING id INTO replacement;
    PERFORM app_private.submit_resource(uploader, resource, gen_random_uuid(), replacement);
    IF NOT EXISTS (SELECT FROM public.resources WHERE id = resource AND status = 'processing' AND current_revision_id = replacement) THEN
        RAISE EXCEPTION 'Replacement failed to enter checks';
    END IF;
    UPDATE public.resource_revisions SET check_status = 'passed' WHERE id = replacement;
    PERFORM app_private.queue_content_check(replacement);
    PERFORM app_private.complete_content_check(
        (app_private.claim_content_check(NULL,replacement)->>'id')::uuid,1,'local',0.1,NULL);
    PERFORM app_private.review_resource(moderator, resource, 'published');
    FOREACH student_id IN ARRAY student_ids LOOP
        INSERT INTO public.resource_reports(user_id, resource_id, reason)
        VALUES (student_id, resource, 'Synthetic report');
    END LOOP;
    IF NOT EXISTS (SELECT FROM public.resources WHERE id = resource AND status = 'hidden')
        OR EXISTS (SELECT FROM public.resource_search_documents WHERE resource_id = resource)
        OR NOT EXISTS (SELECT FROM public.event_outbox WHERE entity_id = resource AND payload->>'to' = 'hidden')
        OR NOT EXISTS (SELECT FROM public.audit_log WHERE entity_id = resource AND action = 'hidden') THEN
        RAISE EXCEPTION 'Report threshold, search removal, event, or audit failed';
    END IF;
    IF has_table_privilege('authenticated', 'public.resources', 'SELECT,INSERT,UPDATE,DELETE') THEN
        RAISE EXCEPTION 'Resource tables are directly accessible to authenticated clients';
    END IF;
END;
$$;
ROLLBACK;
SELECT 'PASS: support, owner edits, catalogue decline audit, submission, replacement, search and report hiding';
