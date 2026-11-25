-- Workflow contracts for the trusted backend. Keep existing migrations intact.
BEGIN;

CREATE FUNCTION app_private.submit_resource(actor_id uuid, resource_uuid uuid, request_key uuid, revision_uuid uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE r public.resources; v public.resource_revisions; existing public.resource_submissions;
        cfg public.platform_settings; usage integer; result uuid; local_day date;
BEGIN
    -- Serialise per-user quota and per-resource submission; retries return the original submission.
    PERFORM 1 FROM public.profiles WHERE id=actor_id FOR UPDATE;
    SELECT * INTO existing FROM public.resource_submissions WHERE idempotency_key=request_key;
    IF existing.id IS NOT NULL THEN
        IF existing.resource_id <> resource_uuid OR existing.submitted_by <> actor_id OR (revision_uuid IS NOT NULL AND existing.revision_id <> revision_uuid) THEN RAISE EXCEPTION 'Idempotency key already used'; END IF;
        RETURN existing.id;
    END IF;
    IF NOT app_private.is_active_student(actor_id) THEN RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE='42501'; END IF;
    SELECT * INTO STRICT r FROM public.resources WHERE id=resource_uuid FOR UPDATE;
    IF r.uploader_id <> actor_id OR r.status NOT IN ('draft','published','changes_requested','rejected','check_failed','archived') THEN
        RAISE EXCEPTION 'Resource cannot be submitted by this user in this state';
    END IF;
    SELECT * INTO STRICT v FROM public.resource_revisions WHERE id=coalesce(revision_uuid, r.current_revision_id) AND resource_id=r.id;
    IF v.sharing_rights_confirmed_at IS NULL THEN RAISE EXCEPTION 'Sharing rights confirmation required'; END IF;
    IF r.offering_id IS NULL OR r.resource_type_id IS NULL OR r.title IS NULL OR length(btrim(r.title)) NOT BETWEEN 5 AND 120 THEN
        RAISE EXCEPTION 'Complete the upload details before submission';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.resource_types WHERE id=r.resource_type_id AND is_active) THEN RAISE EXCEPTION 'Resource type is inactive'; END IF;
    IF v.content_kind='files' AND (NOT EXISTS(SELECT 1 FROM public.resource_files WHERE revision_id=v.id)
        OR EXISTS(SELECT 1 FROM public.resource_files WHERE revision_id=v.id AND upload_completed_at IS NULL)) THEN
        RAISE EXCEPTION 'Complete all file uploads before submission';
    END IF;
    SELECT * INTO STRICT cfg FROM public.platform_settings;
    IF r.first_submitted_at IS NULL THEN
        local_day:=timezone(cfg.upload_timezone,now())::date;
        INSERT INTO public.upload_daily_usage(user_id,upload_date,submission_count) VALUES(actor_id,local_day,1)
        ON CONFLICT(user_id,upload_date) DO UPDATE SET submission_count=public.upload_daily_usage.submission_count+1
        RETURNING submission_count INTO usage;
        IF usage > cfg.daily_upload_limit THEN RAISE EXCEPTION 'Daily upload limit reached'; END IF;
    END IF;
    INSERT INTO public.resource_submissions(resource_id,revision_id,submitted_by,idempotency_key)
    VALUES(r.id,v.id,actor_id,request_key) RETURNING id INTO result;
    UPDATE public.resources SET status='processing',current_revision_id=v.id,first_submitted_at=coalesce(first_submitted_at,now()) WHERE id=r.id;
    INSERT INTO public.file_check_jobs(revision_id) VALUES(v.id) ON CONFLICT(revision_id) DO NOTHING;
    RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.submit_resource(actor_id uuid, resource_uuid uuid, request_key uuid)
RETURNS uuid LANGUAGE sql SET search_path = '' AS $$
    SELECT app_private.submit_resource(actor_id, resource_uuid, request_key, NULL::uuid);
$$;

ALTER TABLE public.profiles ADD CONSTRAINT profiles_suspension_reason_required
    CHECK (suspended_at IS NULL OR nullif(btrim(suspension_reason), '') IS NOT NULL);

CREATE FUNCTION app_private.is_allowed_registration_email(email_address text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT coalesce(email_address ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND EXISTS (
        SELECT 1 FROM public.allowed_email_domains d
        WHERE d.is_active AND d.domain = lower(split_part(email_address, '@', 2))
    ), false);
$$;

CREATE FUNCTION app_private.search_suggestions(query_text text, actor uuid)
RETURNS TABLE(kind text, id uuid, label text)
LANGUAGE sql STABLE SET search_path = '' AS $$
    WITH query AS (
        SELECT lower(btrim(left(query_text, 200))) AS value,
               lower(regexp_replace(btrim(left(query_text, 200)), '[[:space:]-]+', '', 'g')) AS code
    ), matches AS (
        SELECT 'course' AS kind, c.id, c.code || ' ' || c.title AS label
        FROM public.courses c CROSS JOIN query q
        WHERE c.is_active AND (
            starts_with(lower(c.title), q.value) OR starts_with(lower(c.normalized_code), q.code)
            OR EXISTS (SELECT 1 FROM public.course_aliases a WHERE a.course_id = c.id
                AND starts_with(lower(a.alias), q.value))
        )
        UNION ALL
        SELECT 'instructor', i.id, i.name FROM public.instructors i CROSS JOIN query q
        WHERE i.is_active AND starts_with(lower(i.name), q.value)
    )
    SELECT m.kind, m.id, m.label FROM matches m CROSS JOIN query q
    WHERE length(q.value) >= 2 AND q.code <> '' AND app_private.is_active_student(actor)
    ORDER BY m.label, m.id LIMIT 10;
$$;

-- An administrator can resolve a batch request without consuming the student's one self-correction.
CREATE FUNCTION app_private.review_batch_change(actor uuid, request_uuid uuid, approve boolean, reason text)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE request public.batch_change_requests;
BEGIN
    IF NOT app_private.has_role(actor, 'administrator') THEN
        RAISE EXCEPTION 'Administrator required' USING ERRCODE = '42501';
    END IF;
    IF approve IS NULL OR nullif(btrim(reason), '') IS NULL THEN
        RAISE EXCEPTION 'Decision and reason required';
    END IF;
    SELECT * INTO STRICT request FROM public.batch_change_requests WHERE id = request_uuid FOR UPDATE;
    IF request.status <> 'pending' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;
    IF approve THEN
        UPDATE public.profiles SET admission_year = request.requested_year WHERE id = request.user_id;
    END IF;
    UPDATE public.batch_change_requests
    SET status = CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
        reviewed_by = actor, reviewed_at = now(), review_reason = reason
    WHERE id = request_uuid;
    INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
    VALUES (actor, 'batch_change_request', request_uuid, CASE WHEN approve THEN 'approved' ELSE 'rejected' END, reason);
END;
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
