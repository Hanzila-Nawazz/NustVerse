-- Synthetic roles and resources. Run as database owner in a disposable database.
BEGIN;
DO $$
DECLARE tag text := upper(left(replace(gen_random_uuid()::text, '-', ''),8));
        campus uuid; school uuid; programme uuid; course uuid; offering uuid; kind uuid;
        uploader uuid := gen_random_uuid(); reviewer uuid := gen_random_uuid();
        resource uuid; revision uuid; job uuid; second_job uuid; input jsonb; result jsonb;
BEGIN
    IF has_table_privilege('nustverse_content_check','public.resources','UPDATE')
        OR has_table_privilege('nustverse_content_check','public.resource_files','SELECT')
        OR has_table_privilege('nustverse_content_check','app_private.content_check_jobs','SELECT')
        OR has_column_privilege('nustverse_api','public.resource_revisions','content_check','UPDATE')
        OR has_function_privilege('authenticated','app_private.claim_content_check(uuid,uuid)','EXECUTE')
        OR has_function_privilege('nustverse_scanner','app_private.complete_content_check(uuid,integer,text,double precision,double precision)','EXECUTE') THEN
        RAISE EXCEPTION 'Content worker grants are too broad';
    END IF;

    INSERT INTO public.campuses(code,name,city) VALUES ('CC'||tag,'Test campus','Test city') RETURNING id INTO campus;
    INSERT INTO public.schools(campus_id,name,abbreviation) VALUES(campus,'Test school','CC'||tag) RETURNING id INTO school;
    INSERT INTO public.programmes(school_id,name,duration_years) VALUES(school,'Test programme',4) RETURNING id INTO programme;
    INSERT INTO public.courses(school_id,code,title) VALUES(school,'CC'||tag,'Test course') RETURNING id INTO course;
    INSERT INTO public.programme_courses(programme_id,course_id) VALUES(programme,course);
    INSERT INTO public.course_offerings(course_id) VALUES(course) RETURNING id INTO offering;
    INSERT INTO public.resource_types(name) VALUES('Test type '||tag) RETURNING id INTO kind;
    INSERT INTO auth.users(id,email,email_confirmed_at)
    VALUES(uploader,uploader||'@example.test',now()),(reviewer,reviewer||'@example.test',now());
    INSERT INTO public.profiles(id,display_name,programme_id,admission_year)
    VALUES(uploader,'Test uploader',programme,2025),(reviewer,'Test reviewer',programme,2025);
    INSERT INTO public.user_roles(user_id,role_code) VALUES(reviewer,'moderator');
    INSERT INTO public.moderator_scopes(user_id,programme_id,admission_year,assigned_by)
    VALUES(reviewer,programme,2025,reviewer);

    INSERT INTO public.resources(uploader_id,offering_id,resource_type_id,title,description)
    VALUES(uploader,offering,kind,'Test paper','Test description') RETURNING id INTO resource;
    INSERT INTO public.resource_revisions(resource_id,revision_number,content_kind,link_url,sharing_rights_confirmed_at)
    VALUES(resource,1,'link','https://example.test/paper',now()) RETURNING id INTO revision;
    PERFORM app_private.submit_resource(uploader,resource,gen_random_uuid(),revision);
    UPDATE public.file_check_jobs SET state='running',attempts=1,lease_until=now()+interval '3 minutes' WHERE revision_id=revision;
    UPDATE public.resource_revisions SET check_status='passed' WHERE id=revision;

    BEGIN
        UPDATE public.resources SET status='pending_review' WHERE id=resource;
        RAISE EXCEPTION 'Resource skipped the new content gate';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    PERFORM app_private.queue_content_check(revision);
    PERFORM app_private.queue_content_check(revision);
    UPDATE public.file_check_jobs SET state='succeeded',lease_until=NULL,completed_at=now() WHERE revision_id=revision;
    SELECT entity_id INTO STRICT job FROM public.event_outbox
    WHERE topic='resource.content_check_requested' AND payload->>'revision_id'=revision::text;
    IF EXISTS(SELECT FROM public.moderation_queue WHERE resource_id=resource) THEN
        RAISE EXCEPTION 'Incomplete content check in review queue';
    END IF;

    SET ROLE nustverse_content_check;
    input:=app_private.claim_content_check(job,revision);
    IF input->>'title' IS DISTINCT FROM 'Test paper' OR input->'files' IS DISTINCT FROM '[]'::jsonb
       OR input->>'attempt' IS DISTINCT FROM '1' OR app_private.claim_content_check(job,revision) IS NOT NULL THEN
        RAISE EXCEPTION 'Invalid input or duplicate content claim';
    END IF;
    RESET ROLE;

    UPDATE app_private.content_check_jobs SET lease_until=now()-interval '1 second' WHERE id=job;
    SET ROLE nustverse_content_check;
    input:=app_private.claim_content_check(job,revision);
    IF input->>'attempt' IS DISTINCT FROM '2' OR app_private.complete_content_check(job,1,'local',0.99,NULL) THEN
        RAISE EXCEPTION 'Stale attempt was not fenced';
    END IF;
    IF NOT app_private.complete_content_check(job,2,'local',0.85,NULL)
       OR app_private.retry_content_check(job,2) THEN
        RAISE EXCEPTION 'Result was not written exactly once';
    END IF;
    RESET ROLE;

    SELECT content_check INTO result FROM public.resource_revisions WHERE id=revision;
    IF result->>'action' IS DISTINCT FROM 'hold' OR result->'text_score' IS DISTINCT FROM '0.85'::jsonb
      OR result->'flagged' IS DISTINCT FROM 'true'::jsonb
      OR NOT EXISTS(SELECT FROM public.moderation_queue WHERE resource_id=resource)
      OR EXISTS(SELECT FROM public.resource_search_documents WHERE resource_id=resource) THEN
        RAISE EXCEPTION 'Flagged result must remain private and in the moderator queue';
    END IF;
    PERFORM app_private.review_resource(reviewer,resource,'published');

    UPDATE public.resources SET title='Changed paper' WHERE id=resource;
    SELECT entity_id INTO STRICT second_job FROM public.event_outbox
    WHERE topic='resource.content_check_requested' AND payload->>'revision_id'=revision::text AND entity_id<>job;
    IF (SELECT status FROM public.resources WHERE id=resource) IS DISTINCT FROM 'processing'
       OR NOT EXISTS (SELECT FROM public.event_outbox WHERE entity_id=resource
                      AND payload->>'from'='published' AND payload->>'to'='processing') THEN
        RAISE EXCEPTION 'Published text edit was not held for screening';
    END IF;
    PERFORM app_private.claim_content_check(second_job,revision);
    PERFORM app_private.retry_content_check(second_job,1);
    IF app_private.claim_content_check(second_job,revision) IS NOT NULL THEN
        RAISE EXCEPTION 'Retry backoff was ignored';
    END IF;
    UPDATE app_private.content_check_jobs SET state='running',attempts=4,lease_until=now()-interval '1 second' WHERE id=second_job;
    PERFORM app_private.claim_content_check(second_job,revision);
    IF (SELECT status FROM public.resources WHERE id=resource) IS DISTINCT FROM 'check_failed'
        OR NOT EXISTS(SELECT FROM public.audit_log WHERE entity_id=resource AND action='check_failed') THEN
        RAISE EXCEPTION 'Exhausted checks must leave a private, auditable failure';
    END IF;
END;
$$;
ROLLBACK;
