-- Missing runtime wiring for the approved Next API / Go worker connection model.
-- Trusted server roles only. Each process still verifies/fences its own actor/job.
-- Passwords are provisioned separately through environment-based local bootstrap.
BEGIN;

CREATE ROLE nustverse_api LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE nustverse_scanner LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE nustverse_notification LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public, app_private, extensions TO nustverse_api, nustverse_scanner, nustverse_notification;
GRANT USAGE ON SCHEMA auth TO nustverse_api, nustverse_notification;
GRANT SELECT (id, email, email_confirmed_at) ON auth.users TO nustverse_api, nustverse_notification;

-- Explicit existing tables: later tables receive no automatic privileges/policies.
GRANT SELECT ON public.campuses, public.schools, public.programmes, public.courses,
    public.programme_courses, public.course_aliases, public.instructors, public.instructor_schools,
    public.terms, public.course_offerings, public.allowed_email_domains, public.resource_types,
    public.profiles, public.roles, public.user_roles, public.moderator_scopes, public.platform_settings,
    public.tags, public.resources, public.resource_revisions, public.resource_files, public.resource_tags,
    public.upload_sessions, public.upload_daily_usage, public.resource_submissions, public.file_check_jobs,
    public.file_hash_claims, public.resource_duplicate_flags, public.catalogue_requests, public.audit_log,
    public.bookmarks, public.helpful_votes, public.resource_reports, public.resource_downloads,
    public.course_follows, public.notification_preferences, public.event_outbox, public.notifications,
    public.resource_search_documents, public.search_no_results, public.support_requests,
    public.profile_directory, public.moderation_queue TO nustverse_api;
GRANT INSERT, UPDATE, DELETE ON public.campuses, public.schools, public.programmes, public.courses,
    public.programme_courses, public.course_aliases, public.instructors, public.instructor_schools,
    public.course_offerings, public.allowed_email_domains, public.resource_types, public.tags TO nustverse_api;
GRANT INSERT ON public.terms, public.profiles, public.catalogue_requests, public.support_requests,
    public.search_no_results, public.audit_log TO nustverse_api;
GRANT UPDATE ON public.profiles, public.catalogue_requests, public.support_requests TO nustverse_api;
GRANT INSERT, DELETE ON public.user_roles, public.moderator_scopes, public.resource_tags,
    public.bookmarks, public.helpful_votes, public.course_follows TO nustverse_api;
GRANT INSERT (uploader_id, offering_id, resource_type_id, title, description),
    UPDATE (status, current_revision_id, first_submitted_at, offering_id, resource_type_id, title, description),
    DELETE ON public.resources TO nustverse_api;
GRANT INSERT (resource_id, revision_number, content_kind, link_url, sharing_rights_confirmed_at),
    UPDATE (sharing_rights_confirmed_at) ON public.resource_revisions TO nustverse_api;
GRANT INSERT (id, revision_id, slot, original_name, byte_size, storage_provider, storage_container, object_key),
    UPDATE (upload_completed_at, object_key), DELETE ON public.resource_files TO nustverse_api;
GRANT INSERT (file_id, requested_by, created_at, expires_at), UPDATE (completed_at)
    ON public.upload_sessions TO nustverse_api;
GRANT INSERT, UPDATE (submission_count) ON public.upload_daily_usage TO nustverse_api;
GRANT INSERT (resource_id, revision_id, submitted_by, idempotency_key)
    ON public.resource_submissions TO nustverse_api;
GRANT INSERT (revision_id) ON public.file_check_jobs TO nustverse_api;
GRANT INSERT ON public.resource_reports, public.resource_downloads TO nustverse_api;
GRANT INSERT, UPDATE (email_enabled) ON public.notification_preferences TO nustverse_api;
GRANT UPDATE (read_at) ON public.notifications TO nustverse_api;
GRANT INSERT (topic, entity_id, payload) ON public.event_outbox TO nustverse_api;
-- Existing SECURITY INVOKER triggers maintain hashes and search atomically.
GRANT INSERT, UPDATE, DELETE ON public.file_hash_claims, public.resource_search_documents TO nustverse_api;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO nustverse_api;

GRANT SELECT ON public.resources, public.resource_revisions, public.resource_files,
    public.file_check_jobs, public.file_hash_claims, public.resource_duplicate_flags,
    public.course_offerings, public.courses, public.course_aliases, public.instructors,
    public.tags, public.resource_tags, public.resource_search_documents TO nustverse_scanner;
GRANT UPDATE (status) ON public.resources TO nustverse_scanner;
GRANT UPDATE (check_status) ON public.resource_revisions TO nustverse_scanner;
GRANT UPDATE (detected_format, sha256, antivirus_result, storage_state, check_status,
    extracted_text, extracted_pages, duplicate_of_file_id) ON public.resource_files TO nustverse_scanner;
GRANT UPDATE (state, attempts, lease_until, available_at, last_error, completed_at)
    ON public.file_check_jobs TO nustverse_scanner;
GRANT INSERT, UPDATE, DELETE ON public.file_hash_claims, public.resource_search_documents TO nustverse_scanner;
GRANT INSERT, UPDATE (similarity) ON public.resource_duplicate_flags TO nustverse_scanner;
GRANT INSERT ON public.audit_log TO nustverse_scanner;
GRANT INSERT (topic, entity_id, payload) ON public.event_outbox TO nustverse_scanner;
GRANT EXECUTE ON FUNCTION app_private.sync_hash_claim(uuid), app_private.refresh_resource_search(uuid)
    TO nustverse_scanner;

GRANT SELECT ON public.resources, public.course_offerings, public.courses, public.profiles,
    public.user_roles, public.moderator_scopes, public.programme_courses, public.notification_preferences,
    public.course_follows, public.audit_log, public.event_outbox, public.notifications,
    public.email_deliveries, public.platform_settings, public.moderation_queue TO nustverse_notification;
GRANT INSERT ON public.notifications, public.email_deliveries TO nustverse_notification;
GRANT UPDATE (attempts, available_at, sent_at, last_error) ON public.email_deliveries TO nustverse_notification;
GRANT UPDATE (delivered_at) ON public.event_outbox TO nustverse_notification;

-- These are service-role policies, not per-student policies. Browser roles stay closed.
-- Column/table privileges above remain authoritative; policies never grant a SQL operation.
DO $$
DECLARE entry record;
BEGIN
    FOR entry IN
        SELECT DISTINCT grantee, table_name
        FROM information_schema.role_table_grants
        WHERE table_schema='public'
          AND grantee IN ('nustverse_api','nustverse_scanner','nustverse_notification')
          AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname='public')
        UNION
        SELECT DISTINCT grantee, table_name FROM information_schema.role_column_grants
        WHERE table_schema='public'
          AND grantee IN ('nustverse_api','nustverse_scanner','nustverse_notification')
          AND table_name IN (SELECT tablename FROM pg_tables WHERE schemaname='public')
    LOOP
        EXECUTE format('CREATE POLICY %I ON public.%I TO %I USING (true) WITH CHECK (true)',
            entry.grantee, entry.table_name, entry.grantee);
    END LOOP;
END;
$$;
COMMIT;
