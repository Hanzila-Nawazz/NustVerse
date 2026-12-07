-- Run content moderation after file verification while the resource is private.
BEGIN;

CREATE ROLE nustverse_content_check LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT USAGE ON SCHEMA app_private TO nustverse_content_check;

INSERT INTO public.app_settings(key,value_type,value,default_value,min_value,max_value,allowed_values,description)
VALUES
    ('content_checks.text_threshold','number','0.85','0.85',0,1,NULL,'Toxicity score threshold for holding content'),
    ('content_checks.image_threshold','number','0.85','0.85',0,1,NULL,'NSFW image score threshold for holding content'),
    ('content_checks.action','enum_list','["hold"]','["hold"]',NULL,NULL,'["hold"]','Hold flagged content privately for a reviewer decision');

ALTER TABLE public.resource_revisions ADD COLUMN content_check jsonb
    CHECK (content_check IS NULL OR jsonb_typeof(content_check) = 'object');

CREATE TABLE app_private.content_check_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision_id uuid NOT NULL REFERENCES public.resource_revisions(id) ON DELETE CASCADE,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','succeeded','failed')),
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
    available_at timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    completed_at timestamptz,
    CHECK ((state = 'running') = (lease_until IS NOT NULL)),
    CHECK ((state IN ('succeeded','failed')) = (completed_at IS NOT NULL))
);
CREATE UNIQUE INDEX content_check_jobs_active_idx ON app_private.content_check_jobs(revision_id)
    WHERE state IN ('queued','running');
CREATE INDEX content_check_jobs_due_idx ON app_private.content_check_jobs(available_at,id)
    WHERE state IN ('queued','running');
ALTER TABLE app_private.content_check_jobs ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION app_private.queue_content_check(revision_uuid uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job_uuid uuid;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.resource_revisions v JOIN public.resources r ON r.id=v.resource_id
        WHERE v.id=revision_uuid AND v.check_status='passed'
          AND r.current_revision_id=v.id AND r.status='processing'
    ) THEN
        RAISE EXCEPTION 'Content check requires a verified current revision' USING ERRCODE='23514';
    END IF;
    INSERT INTO app_private.content_check_jobs(revision_id) VALUES(revision_uuid)
    ON CONFLICT (revision_id) WHERE state IN ('queued','running') DO NOTHING
    RETURNING id INTO job_uuid;
    IF job_uuid IS NOT NULL THEN
        UPDATE public.resource_revisions SET content_check=NULL WHERE id=revision_uuid;
        INSERT INTO public.event_outbox(topic,entity_id,payload)
        VALUES ('resource.content_check_requested',job_uuid,jsonb_build_object('revision_id',revision_uuid));
    END IF;
END;
$$;

-- Text edits on published resources must pass the same gate; tag-only edits stay published.
CREATE FUNCTION app_private.guard_content_review() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF OLD.status='published' AND NEW.status='published'
       AND (NEW.title,NEW.description) IS DISTINCT FROM (OLD.title,OLD.description) THEN
        NEW.status:='processing';
    ELSIF OLD.status='processing' AND NEW.status='pending_review'
          AND EXISTS (
              SELECT 1 FROM public.resource_revisions v
              WHERE v.id=NEW.current_revision_id AND v.content_check IS NULL
          ) THEN
        RAISE EXCEPTION 'Content check must finish before review' USING ERRCODE='23514';
    ELSIF OLD.status='pending_review' AND NEW.status='changes_requested'
          AND EXISTS (SELECT 1 FROM public.resource_revisions v WHERE v.id=OLD.current_revision_id
                      AND v.content_check->'flagged'='true'::jsonb) THEN
        RAISE EXCEPTION 'Invalid review decision';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resources_content_review_guard BEFORE UPDATE ON public.resources
FOR EACH ROW EXECUTE FUNCTION app_private.guard_content_review();

CREATE FUNCTION app_private.queue_edited_content() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM app_private.queue_content_check(NEW.current_revision_id);
    RETURN NEW;
END;
$$;
CREATE TRIGGER resources_queue_edited_content AFTER UPDATE ON public.resources
FOR EACH ROW WHEN (OLD.status='published' AND NEW.status='processing'
    AND OLD.current_revision_id=NEW.current_revision_id
    AND (NEW.title,NEW.description) IS DISTINCT FROM (OLD.title,OLD.description))
EXECUTE FUNCTION app_private.queue_edited_content();

-- Metadata updates can change status inside a BEFORE trigger.
DROP TRIGGER resources_outbox ON public.resources;
CREATE TRIGGER resources_outbox AFTER UPDATE ON public.resources
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION app_private.enqueue_workflow_event();

CREATE FUNCTION app_private.fail_content_check(job_uuid uuid, revision_uuid uuid) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE resource_uuid uuid;
BEGIN
    UPDATE app_private.content_check_jobs
    SET state='failed',lease_until=NULL,completed_at=now() WHERE id=job_uuid;
    UPDATE public.resources SET status='check_failed'
    WHERE current_revision_id=revision_uuid AND status='processing' RETURNING id INTO resource_uuid;
    IF resource_uuid IS NOT NULL THEN
        INSERT INTO public.audit_log(entity_type,entity_id,action,reason)
        VALUES ('resource',resource_uuid,'check_failed','Content checks exhausted');
    END IF;
END;
$$;

CREATE FUNCTION app_private.claim_content_check(job_uuid uuid, revision_uuid uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job app_private.content_check_jobs; input jsonb;
BEGIN
    SELECT * INTO job FROM app_private.content_check_jobs j
    WHERE (job_uuid IS NULL OR j.id=job_uuid) AND (revision_uuid IS NULL OR j.revision_id=revision_uuid)
      AND ((j.state='queued' AND j.available_at<=now()) OR (j.state='running' AND j.lease_until<=now()))
    ORDER BY j.available_at,j.id LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF job.attempts >= app_private.setting('checks.attempts')::integer THEN
        PERFORM app_private.fail_content_check(job.id,job.revision_id);
        RETURN NULL;
    END IF;

    SELECT jsonb_build_object('id',job.id,'attempt',job.attempts+1,'title',r.title,'description',r.description,
        'files',coalesce((
            SELECT jsonb_agg(jsonb_build_object('format',f.detected_format,'key',f.object_key,
                'bucket',f.storage_container,'bytes',f.byte_size,'text',f.extracted_text) ORDER BY f.slot)
            FROM public.resource_files f WHERE f.revision_id=v.id AND f.storage_state='clean' AND f.check_status='passed'
        ),'[]'::jsonb))
    INTO input FROM public.resource_revisions v JOIN public.resources r ON r.id=v.resource_id
    WHERE v.id=job.revision_id AND r.current_revision_id=v.id AND r.status='processing' AND v.check_status='passed';

    IF input IS NULL THEN
        UPDATE app_private.content_check_jobs SET state='failed',lease_until=NULL,completed_at=now() WHERE id=job.id;
        RETURN NULL;
    END IF;
    UPDATE app_private.content_check_jobs SET state='running',attempts=attempts+1,lease_until=now()+interval '3 minutes'
    WHERE id=job.id;
    RETURN input;
END;
$$;

CREATE FUNCTION app_private.retry_content_check(job_uuid uuid, attempt_number integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job app_private.content_check_jobs;
BEGIN
    SELECT * INTO job FROM app_private.content_check_jobs j
    WHERE j.id=job_uuid AND j.attempts=attempt_number AND j.state='running' AND j.lease_until>now() FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    IF job.attempts >= app_private.setting('checks.attempts')::integer THEN
        PERFORM app_private.fail_content_check(job.id,job.revision_id);
    ELSE
        UPDATE app_private.content_check_jobs
        SET state='queued',lease_until=NULL,available_at=now()+make_interval(secs=>5*(2^(attempt_number-1)))
        WHERE id=job.id;
    END IF;
    RETURN true;
END;
$$;

CREATE FUNCTION app_private.complete_content_check(
    job_uuid uuid, attempt_number integer, provider text, text_score double precision, image_score double precision
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job app_private.content_check_jobs; resource_uuid uuid; policy jsonb;
        text_threshold double precision; image_threshold double precision; flagged boolean; action text;
BEGIN
    IF provider IS NULL OR provider NOT IN ('local','azure')
       OR text_score NOT BETWEEN 0 AND 1 OR image_score NOT BETWEEN 0 AND 1 THEN
        RAISE EXCEPTION 'Invalid content scores' USING ERRCODE='23514';
    END IF;
    SELECT * INTO job FROM app_private.content_check_jobs j
    WHERE j.id=job_uuid AND j.attempts=attempt_number AND j.state='running' AND j.lease_until>now() FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT r.id INTO resource_uuid FROM public.resources r JOIN public.resource_revisions v ON v.id=r.current_revision_id
    WHERE v.id=job.revision_id AND v.check_status='passed' AND r.status='processing' FOR UPDATE OF r;
    IF NOT FOUND THEN RETURN false; END IF;
    SELECT jsonb_object_agg(key,value) INTO policy FROM public.app_settings WHERE key LIKE 'content_checks.%';
    text_threshold:=(policy->>'content_checks.text_threshold')::double precision;
    image_threshold:=(policy->>'content_checks.image_threshold')::double precision;
    action:=policy->'content_checks.action'->>0;
    IF action IS DISTINCT FROM 'hold' OR text_threshold IS NULL OR image_threshold IS NULL THEN
        RAISE EXCEPTION 'Invalid content check policy' USING ERRCODE='23514';
    END IF;
    flagged:=coalesce(text_score>=text_threshold OR image_score>=image_threshold,false);
    UPDATE public.resource_revisions SET content_check=jsonb_build_object(
        'provider',provider,'text_score',text_score,'image_score',image_score,'flagged',flagged,
        'text_threshold',text_threshold,'image_threshold',image_threshold,'action',CASE WHEN flagged THEN action END,
        'checked_at',now()
    ) WHERE id=job.revision_id;
    UPDATE public.resources SET status='pending_review' WHERE id=resource_uuid;
    UPDATE app_private.content_check_jobs SET state='succeeded',lease_until=NULL,completed_at=now() WHERE id=job.id;
    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION app_private.queue_content_check(uuid), app_private.guard_content_review(),
    app_private.queue_edited_content(), app_private.fail_content_check(uuid,uuid),
    app_private.claim_content_check(uuid,uuid), app_private.retry_content_check(uuid,integer),
    app_private.complete_content_check(uuid,integer,text,double precision,double precision)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.queue_content_check(uuid) TO nustverse_scanner;
GRANT EXECUTE ON FUNCTION app_private.claim_content_check(uuid,uuid), app_private.retry_content_check(uuid,integer),
    app_private.complete_content_check(uuid,integer,text,double precision,double precision) TO nustverse_content_check;

COMMIT;
