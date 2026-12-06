-- Owner-approved runtime business settings. Preserve existing schema history.
BEGIN;

CREATE TABLE public.app_settings (
    id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
    value_type text NOT NULL CHECK (value_type IN ('integer','number','boolean','enum_list','timezone','subject','template')),
    value jsonb NOT NULL,
    default_value jsonb NOT NULL,
    min_value numeric,
    max_value numeric,
    allowed_values jsonb,
    description text NOT NULL,
    updated_by uuid REFERENCES public.profiles(id),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (min_value <= max_value)
);

WITH defaults(key,value_type,value,min_value,max_value,allowed_values,description) AS (VALUES
    ('uploads.daily_limit', 'integer', '15'::jsonb, 1, 500, NULL, 'Daily first submissions per student'),
    ('uploads.timezone', 'timezone', '"Asia/Karachi"'::jsonb, NULL, NULL, NULL, 'IANA timezone for the daily quota'),
    ('uploads.max_bytes', 'integer', '26214400'::jsonb, 1, 26214400, NULL, 'Maximum bytes per uploaded file'),
    ('uploads.max_files', 'integer', '5'::jsonb, 1, 5, NULL, 'Maximum files per revision'),
    ('uploads.max_tags', 'integer', '5'::jsonb, 0, 5, NULL, 'Maximum tags per resource'),
    ('uploads.formats', 'enum_list', '["pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"]'::jsonb, NULL, NULL, '["pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"]'::jsonb, 'Allowed file formats'),
    ('uploads.enabled', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Allow new submissions and upload URLs'),
    ('uploads.links_enabled', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Allow submission of external links'),
    ('uploads.url_seconds', 'integer', '600'::jsonb, 5, 600, NULL, 'Signed upload lifetime in seconds'),
    ('downloads.url_seconds', 'integer', '300'::jsonb, 5, 300, NULL, 'Signed download and preview lifetime in seconds'),
    ('auth.verification_seconds', 'integer', '86400'::jsonb, 60, 86400, NULL, 'Signup verification lifetime in seconds, bounded by the Auth provider'),
    ('rate.public', 'integer', '120'::jsonb, 1, 1200, NULL, 'Requests per minute for the public bucket'),
    ('rate.auth', 'integer', '10'::jsonb, 1, 1200, NULL, 'Requests per minute for the auth bucket'),
    ('rate.student', 'integer', '120'::jsonb, 1, 1200, NULL, 'Requests per minute for the student bucket'),
    ('rate.moderator', 'integer', '120'::jsonb, 1, 1200, NULL, 'Requests per minute for the moderator bucket'),
    ('rate.administrator', 'integer', '120'::jsonb, 1, 1200, NULL, 'Requests per minute for the administrator bucket'),
    ('rate.search', 'integer', '60'::jsonb, 1, 1200, NULL, 'Requests per minute for the search bucket'),
    ('rate.signing', 'integer', '60'::jsonb, 1, 1200, NULL, 'Requests per minute for the signing bucket'),
    ('pagination.default', 'integer', '20'::jsonb, 1, 100, NULL, 'Default list page size, capped by pagination.max_size'),
    ('pagination.max_size', 'integer', '100'::jsonb, 1, 100, NULL, 'Maximum requested list page size'),
    ('pagination.max_page', 'integer', '500'::jsonb, 1, 500, NULL, 'Maximum page number'),
    ('search.page_size', 'integer', '20'::jsonb, 1, 100, NULL, 'Search result page size'),
    ('search.suggestion_limit', 'integer', '10'::jsonb, 1, 50, NULL, 'Maximum search suggestions'),
    ('search.suggestion_min_chars', 'integer', '2'::jsonb, 1, 20, NULL, 'Minimum characters for suggestions'),
    ('search.log_empty', 'boolean', 'false'::jsonb, NULL, NULL, NULL, 'Record no-result search terms'),
    ('search.fallback_below', 'integer', '5'::jsonb, 0, 100, NULL, 'FTS hits below which trigram fallback runs, zero disables fallback'),
    ('search.trigram_min', 'number', '0.3'::jsonb, 0.3, 1, NULL, 'Minimum trigram similarity for fallback'),
    ('search.title_weight', 'number', '1.0'::jsonb, 0, 1, NULL, 'Ranking weight for title weight'),
    ('search.course_weight', 'number', '0.4'::jsonb, 0, 1, NULL, 'Ranking weight for course weight'),
    ('search.metadata_weight', 'number', '0.2'::jsonb, 0, 1, NULL, 'Ranking weight for metadata weight'),
    ('search.content_weight', 'number', '0.1'::jsonb, 0, 1, NULL, 'Ranking weight for content weight'),
    ('search.helpful_weight', 'number', '0.002'::jsonb, 0, 1, NULL, 'Ranking weight for helpful weight'),
    ('search.recent_boost', 'number', '0.02'::jsonb, 0, 1, NULL, 'Ranking weight for recent boost'),
    ('search.programme_boost', 'number', '0.05'::jsonb, 0, 1, NULL, 'Ranking weight for programme boost'),
    ('search.helpful_cap', 'integer', '50'::jsonb, 0, 1000, NULL, 'Maximum votes used in the ranking score'),
    ('search.recent_days', 'integer', '365'::jsonb, 1, 3650, NULL, 'Age window for the recency boost'),
    ('profiles.academic_start_month', 'integer', '9'::jsonb, 1, 12, NULL, 'Academic year rollover month'),
    ('moderation.report_threshold', 'integer', '3'::jsonb, 1, 100, NULL, 'Distinct reports before automatic hiding'),
    ('moderation.auto_hide', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Automatically hide when the report threshold is reached'),
    ('moderation.escalation_hours', 'integer', '72'::jsonb, 1, 720, NULL, 'Hours pending before escalation'),
    ('checks.extract_pages', 'integer', '50'::jsonb, 0, 50, NULL, 'Maximum pages or slides used for text extraction, zero disables extraction'),
    ('checks.title_similarity', 'number', '0.6'::jsonb, 0, 1, NULL, 'Minimum same-course title similarity for flagging'),
    ('checks.title_flags', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Flag potentially duplicate titles for moderator review'),
    ('checks.attempts', 'integer', '4'::jsonb, 1, 4, NULL, 'Total scan attempts including the initial attempt'),
    ('notifications.digest_hour', 'integer', '9'::jsonb, 0, 23, NULL, 'Local hour for daily moderator email'),
    ('notifications.digest_minute', 'integer', '0'::jsonb, 0, 59, NULL, 'Local minute for daily moderator email'),
    ('notifications.digest_timezone', 'timezone', '"Asia/Karachi"'::jsonb, NULL, NULL, NULL, 'IANA timezone for the daily digest'),
    ('notifications.email_attempts', 'integer', '5'::jsonb, 1, 5, NULL, 'Total email delivery attempts'),
    ('notifications.uploader_inbox', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Enable uploader inbox'),
    ('notifications.moderator_inbox', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Enable moderator inbox'),
    ('notifications.course_inbox', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Enable course inbox'),
    ('notifications.decision_email', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Enable decision email'),
    ('notifications.digest_email', 'boolean', 'true'::jsonb, NULL, NULL, NULL, 'Enable digest email'),
    ('notifications.changes_requested_subject', 'subject', '"Resource changes requested"'::jsonb, 1, 180, '["name", "title", "resource_id", "course", "reason"]'::jsonb, 'Subject template for changes_requested'),
    ('notifications.changes_requested_body', 'template', '"Hello {{name}},\n\nYour resource {{title}} ({{resource_id}}, {{course}}) was changes requested.\nReason: {{reason}}\n\nUse your NustVerse client to review the decision.\n"'::jsonb, 1, 4000, '["name", "title", "resource_id", "course", "reason"]'::jsonb, 'Plain text template for changes_requested'),
    ('notifications.rejected_subject', 'subject', '"Resource rejected"'::jsonb, 1, 180, '["name", "title", "resource_id", "course", "reason"]'::jsonb, 'Subject template for rejected'),
    ('notifications.rejected_body', 'template', '"Hello {{name}},\n\nYour resource {{title}} ({{resource_id}}, {{course}}) was rejected.\nReason: {{reason}}\n\nUse your NustVerse client to review the decision.\n"'::jsonb, 1, 4000, '["name", "title", "resource_id", "course", "reason"]'::jsonb, 'Plain text template for rejected'),
    ('notifications.digest_subject', 'subject', '"NustVerse moderator summary"'::jsonb, 1, 180, '["date", "pending", "escalated", "name"]'::jsonb, 'Subject template for digest'),
    ('notifications.digest_body', 'template', '"Moderator summary for {{date}}: {{pending}} pending, {{escalated}} escalated. Use your NustVerse client to review the queue."'::jsonb, 1, 4000, '["date", "pending", "escalated", "name"]'::jsonb, 'Plain text template for digest')
)
INSERT INTO public.app_settings(key,value_type,value,default_value,min_value,max_value,allowed_values,description)
SELECT key,value_type,value,value,min_value,max_value,allowed_values,description FROM defaults;

-- Keep existing SQL functions and views on their established, transactionally updated projection.
WITH legacy AS (
    SELECT jsonb_build_object(
        'profiles.academic_start_month',academic_year_start_month,'uploads.timezone',upload_timezone,
        'uploads.daily_limit',daily_upload_limit,'moderation.report_threshold',report_hide_threshold,
        'moderation.escalation_hours',moderation_escalation_hours) AS values
    FROM public.platform_settings
)
UPDATE public.app_settings s SET value=legacy.values->s.key FROM legacy WHERE legacy.values ? s.key;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.app_settings TO nustverse_api, nustverse_scanner, nustverse_notification;
CREATE POLICY settings_runtime_read ON public.app_settings
    FOR SELECT TO nustverse_api, nustverse_scanner, nustverse_notification USING (true);

CREATE FUNCTION app_private.setting(setting_key text) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT value FROM public.app_settings WHERE key=setting_key;
$$;

CREATE FUNCTION app_private.patch_app_setting(actor uuid, setting_key text, new_value jsonb, change_reason text)
RETURNS public.app_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s public.app_settings; previous jsonb; raw text; number numeric; token text[];
BEGIN
    PERFORM 1 FROM public.profiles WHERE id=actor FOR UPDATE;
    IF NOT app_private.is_active_student(actor) OR NOT app_private.has_role(actor,'administrator') THEN
        RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';
    END IF;
    IF change_reason IS NULL OR length(btrim(change_reason)) NOT BETWEEN 1 AND 2000 THEN
        RAISE EXCEPTION 'Setting change reason required' USING ERRCODE='23514';
    END IF;
    SELECT * INTO STRICT s FROM public.app_settings WHERE key=setting_key FOR UPDATE;
    previous := s.value;
    raw := new_value #>> '{}';
    CASE s.value_type
    WHEN 'integer','number' THEN
        IF jsonb_typeof(new_value) = 'number' THEN
            number := raw::numeric;
            IF number NOT BETWEEN s.min_value AND s.max_value OR (s.value_type='integer' AND trunc(number)<>number) THEN
                number := NULL;
            END IF;
        END IF;
        IF number IS NULL THEN RAISE EXCEPTION 'Invalid numeric setting' USING ERRCODE='23514'; END IF;
    WHEN 'boolean' THEN
        IF jsonb_typeof(new_value) IS DISTINCT FROM 'boolean' THEN
            RAISE EXCEPTION 'Expected a boolean' USING ERRCODE='23514';
        END IF;
    WHEN 'enum_list' THEN
        IF jsonb_typeof(new_value) IS DISTINCT FROM 'array' OR NOT new_value <@ s.allowed_values THEN
            RAISE EXCEPTION 'Invalid list setting' USING ERRCODE='23514';
        END IF;
        IF jsonb_array_length(new_value)=0 OR jsonb_array_length(new_value) <>
            (SELECT count(DISTINCT item) FROM jsonb_array_elements(new_value) AS v(item)) THEN
            RAISE EXCEPTION 'List must be nonempty with unique values' USING ERRCODE='23514';
        END IF;
    WHEN 'timezone' THEN
        IF jsonb_typeof(new_value) IS DISTINCT FROM 'string' OR length(raw)>100 OR raw LIKE 'posix/%' OR raw LIKE 'right/%'
            OR NOT EXISTS (SELECT FROM pg_catalog.pg_timezone_names WHERE name=raw) THEN
            RAISE EXCEPTION 'Unknown timezone' USING ERRCODE='23514';
        END IF;
    WHEN 'subject','template' THEN
        IF jsonb_typeof(new_value) IS DISTINCT FROM 'string' OR length(btrim(raw)) NOT BETWEEN s.min_value AND s.max_value
            OR length(raw)>s.max_value OR (s.value_type='subject' AND raw ~ '[[:cntrl:]]') THEN
            RAISE EXCEPTION 'Invalid template' USING ERRCODE='23514';
        END IF;
        FOR token IN SELECT regexp_matches(raw,'\{\{([^{}]*)\}\}','g') LOOP
            IF NOT (s.allowed_values ? token[1]) THEN
                RAISE EXCEPTION 'Unknown template placeholder' USING ERRCODE='23514';
            END IF;
        END LOOP;
        IF regexp_replace(raw,'\{\{[^{}]*\}\}','','g') ~ '[{}]' THEN
            RAISE EXCEPTION 'Malformed template placeholder' USING ERRCODE='23514';
        END IF;
    END CASE;
    IF new_value=previous THEN RETURN s; END IF;
    UPDATE public.app_settings SET value=new_value, updated_by=actor, updated_at=clock_timestamp()
    WHERE key=setting_key RETURNING * INTO s;

    IF setting_key IN ('profiles.academic_start_month','uploads.timezone','uploads.daily_limit',
            'moderation.report_threshold','moderation.escalation_hours') THEN
        UPDATE public.platform_settings SET
            academic_year_start_month=CASE WHEN setting_key='profiles.academic_start_month' THEN raw::smallint ELSE academic_year_start_month END,
            upload_timezone=CASE WHEN setting_key='uploads.timezone' THEN raw ELSE upload_timezone END,
            daily_upload_limit=CASE WHEN setting_key='uploads.daily_limit' THEN raw::integer ELSE daily_upload_limit END,
            report_hide_threshold=CASE WHEN setting_key='moderation.report_threshold' THEN raw::integer ELSE report_hide_threshold END,
            moderation_escalation_hours=CASE WHEN setting_key='moderation.escalation_hours' THEN raw::integer ELSE moderation_escalation_hours END,
            updated_at=s.updated_at;
    END IF;
    INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason,details)
    VALUES(actor,'app_setting',s.id,'setting_updated',btrim(change_reason),
        jsonb_build_object('setting_key',s.key,'previous_value',previous,'value',new_value));
    INSERT INTO public.event_outbox(topic,entity_id,payload)
    VALUES('settings.changed',s.id,jsonb_build_object('key',s.key));
    RETURN s;
END;
$$;

-- Only return a boolean, never grant the API role access to Auth token columns.
CREATE FUNCTION app_private.signup_token_current(token_hash text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM auth.users
        WHERE confirmation_token=token_hash AND email_confirmed_at IS NULL
          AND confirmation_sent_at >= statement_timestamp()
            - make_interval(secs => app_private.setting('auth.verification_seconds')::integer)
    );
$$;

REVOKE ALL ON FUNCTION app_private.setting(text), app_private.patch_app_setting(uuid,text,jsonb,text),
    app_private.signup_token_current(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.setting(text) TO nustverse_api,nustverse_scanner,nustverse_notification;
GRANT EXECUTE ON FUNCTION app_private.patch_app_setting(uuid,text,jsonb,text), app_private.signup_token_current(text) TO nustverse_api;

CREATE OR REPLACE FUNCTION app_private.search_resources(
    query_text text, actor uuid, school_filter uuid DEFAULT NULL, programme_filter uuid DEFAULT NULL,
    course_filter uuid DEFAULT NULL, instructor_filter uuid DEFAULT NULL, type_filter uuid DEFAULT NULL,
    term_filter uuid DEFAULT NULL, format_filter text DEFAULT NULL, sort_by text DEFAULT 'relevance',
    page_number integer DEFAULT 1
) RETURNS TABLE(resource_id uuid, score double precision, helpful bigint, published_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' SET pg_trgm.similarity_threshold = '0.3' AS $$
    WITH q AS (
        SELECT websearch_to_tsquery('simple',
            regexp_replace(btrim(left(query_text, 200)), U&'\\m([A-Za-z]{2,})[ -]+([0-9]{2,})\\M', '\1\2', 'g')
        ) AS terms, btrim(left(query_text, 200)) AS raw
    ), policy AS MATERIALIZED (
        SELECT ARRAY[app_private.setting('search.content_weight')::real, app_private.setting('search.metadata_weight')::real,
                     app_private.setting('search.course_weight')::real, app_private.setting('search.title_weight')::real] AS weights,
               app_private.setting('search.fallback_below')::integer AS fallback_below,
               app_private.setting('search.trigram_min')::real AS trigram_min,
               app_private.setting('search.helpful_cap')::integer AS helpful_cap,
               app_private.setting('search.helpful_weight')::numeric AS helpful_weight,
               app_private.setting('search.recent_days')::integer AS recent_days,
               app_private.setting('search.recent_boost')::numeric AS recent_boost,
               app_private.setting('search.programme_boost')::numeric AS programme_boost,
               app_private.setting('search.page_size')::integer AS page_size
    ), eligible AS NOT MATERIALIZED (
        SELECT r.id, r.published_at, r.offering_id, o.course_id, d.document, d.title, d.course_title
        FROM public.resource_search_documents d JOIN public.resources r ON r.id = d.resource_id
        JOIN public.course_offerings o ON o.id = r.offering_id JOIN public.courses c ON c.id = o.course_id
        WHERE r.status = 'published' AND app_private.is_active_student(actor)
          AND (school_filter IS NULL OR c.school_id = school_filter)
          AND (course_filter IS NULL OR c.id = course_filter)
          AND (instructor_filter IS NULL OR o.instructor_id = instructor_filter)
          AND (type_filter IS NULL OR r.resource_type_id = type_filter)
          AND (term_filter IS NULL OR o.term_id = term_filter)
          AND (programme_filter IS NULL OR EXISTS (SELECT 1 FROM public.programme_courses pc
              WHERE pc.programme_id = programme_filter AND pc.course_id = c.id))
          AND (format_filter IS NULL OR EXISTS (SELECT 1 FROM public.resource_files f WHERE f.revision_id = r.current_revision_id
              AND f.detected_format = format_filter AND f.check_status = 'passed' AND f.storage_state = 'clean'))
    ), exact AS (
        SELECT e.*, ts_rank((SELECT weights FROM policy), e.document, q.terms)::double precision AS rank
        FROM eligible e CROSS JOIN q WHERE q.raw<>'' AND e.document @@ q.terms
        UNION ALL
        SELECT e.*, 0::double precision AS rank FROM eligible e CROSS JOIN q WHERE q.raw=''
    ), matches AS (
        SELECT * FROM exact
        UNION ALL
        SELECT e.*, greatest(extensions.similarity(e.title, q.raw),
            extensions.similarity(e.course_title, q.raw))::double precision AS rank
        FROM eligible e CROSS JOIN q
        WHERE length(q.raw) >= 2 AND (SELECT count(*) FROM exact) < (SELECT fallback_below FROM policy)
            AND NOT (e.document @@ q.terms)
            AND (e.title OPERATOR(extensions.%) q.raw OR e.course_title OPERATOR(extensions.%) q.raw)
            AND greatest(extensions.similarity(e.title,q.raw),extensions.similarity(e.course_title,q.raw)) >= (SELECT trigram_min FROM policy)
    ), ranked AS (
        SELECT m.id, m.published_at, votes.total,
            m.rank + least(votes.total, p.helpful_cap) * p.helpful_weight
            + CASE WHEN m.published_at >= now() - make_interval(days => p.recent_days) THEN p.recent_boost ELSE 0 END
            + CASE WHEN EXISTS (SELECT 1 FROM public.profiles pr JOIN public.programme_courses pc ON pc.programme_id = pr.programme_id
                WHERE pr.id = actor AND pc.course_id = m.course_id) THEN p.programme_boost ELSE 0 END AS score
        FROM matches m CROSS JOIN policy p CROSS JOIN LATERAL (SELECT count(*) AS total FROM public.helpful_votes v WHERE v.resource_id = m.id) votes
    )
    SELECT id, score, total, published_at FROM ranked
    ORDER BY CASE WHEN sort_by = 'newest' THEN published_at END DESC NULLS LAST,
             CASE WHEN sort_by = 'helpful' THEN total END DESC NULLS LAST,
             score DESC, published_at DESC, id
    LIMIT (SELECT page_size FROM policy)
    OFFSET ((greatest(page_number, 1)::bigint - 1) * (SELECT page_size FROM policy));
$$;

CREATE OR REPLACE FUNCTION app_private.search_suggestions(query_text text, actor uuid)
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
    WHERE length(q.value) >= app_private.setting('search.suggestion_min_chars')::integer AND q.code <> '' AND app_private.is_active_student(actor)
    ORDER BY m.label, m.id LIMIT app_private.setting('search.suggestion_limit')::integer;
$$;

CREATE OR REPLACE FUNCTION app_private.submit_resource(actor_id uuid, resource_uuid uuid, request_key uuid, revision_uuid uuid) RETURNS uuid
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
    IF NOT app_private.setting('uploads.enabled')::boolean
        OR (v.content_kind='link' AND NOT app_private.setting('uploads.links_enabled')::boolean) THEN
        RAISE EXCEPTION 'Uploads are disabled by policy' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT 1 FROM public.resource_files f WHERE f.revision_id=v.id AND (
        f.byte_size > app_private.setting('uploads.max_bytes')::integer
        OR f.slot > app_private.setting('uploads.max_files')::integer
        OR NOT (app_private.setting('uploads.formats') ? replace(lower(regexp_replace(f.original_name,'^.*\.','')),'jpeg','jpg'))
    )) THEN RAISE EXCEPTION 'File exceeds upload policy' USING ERRCODE='23514'; END IF;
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

CREATE OR REPLACE FUNCTION app_private.hide_after_reports() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF (SELECT count(*) FROM public.resource_reports WHERE resource_id = NEW.resource_id)
       >= (SELECT report_hide_threshold FROM public.platform_settings)
       AND app_private.setting('moderation.auto_hide')::boolean THEN
        UPDATE public.resources SET status = 'hidden' WHERE id = NEW.resource_id AND status = 'published';
        IF FOUND THEN
            INSERT INTO public.audit_log(entity_type, entity_id, action, reason)
            VALUES ('resource', NEW.resource_id, 'hidden', 'Distinct report threshold reached');
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.limit_resource_tags() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Remove and add a tag instead of changing its identity'; END IF;
    PERFORM 1 FROM public.resources WHERE id = NEW.resource_id FOR UPDATE;
    IF (SELECT count(*) FROM public.resource_tags WHERE resource_id = NEW.resource_id) >= app_private.setting('uploads.max_tags')::integer THEN
        RAISE EXCEPTION 'Resource tag limit reached' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;

ALTER TABLE public.resource_duplicate_flags DROP CONSTRAINT resource_duplicate_flags_similarity_check,
    ADD CONSTRAINT resource_duplicate_flags_similarity_check CHECK (similarity BETWEEN 0 AND 1);

GRANT UPDATE (season) ON public.terms TO nustverse_api;

COMMIT;
