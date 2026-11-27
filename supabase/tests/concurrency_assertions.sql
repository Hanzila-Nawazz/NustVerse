DO $$
DECLARE
    submitted uuid := '20000000-0000-0000-0000-000000000001';
    reported uuid := '20000000-0000-0000-0000-000000000003';
BEGIN
    IF (SELECT count(*) FROM public.resource_submissions WHERE resource_id = submitted) <> 1
        OR (SELECT sum(submission_count) FROM public.upload_daily_usage
            WHERE user_id = '10000000-0000-0000-0000-000000000001') IS DISTINCT FROM 1
        OR (SELECT count(*) FROM public.file_check_jobs j
            JOIN public.resource_revisions v ON v.id = j.revision_id WHERE v.resource_id = submitted) <> 1 THEN
        RAISE EXCEPTION 'Concurrent retry duplicated the submission, quota or job';
    END IF;
    IF (SELECT count(*) FROM public.file_hash_claims WHERE sha256 = repeat('a',64)) <> 1 THEN
        RAISE EXCEPTION 'Duplicate content hash did not produce exactly one claim';
    END IF;
    IF (SELECT count(*) FROM public.resource_reports WHERE resource_id = reported) <> 3
        OR NOT EXISTS (SELECT FROM public.resources WHERE id = reported AND status = 'hidden')
        OR EXISTS (SELECT FROM public.resource_search_documents WHERE resource_id = reported)
        OR (SELECT count(*) FROM public.audit_log WHERE entity_id = reported AND action = 'hidden') <> 1 THEN
        RAISE EXCEPTION 'Concurrent reports did not hide the resource exactly once';
    END IF;
END;
$$;
SELECT 'PASS: simultaneous submission retries, duplicate file claims and report hiding';
