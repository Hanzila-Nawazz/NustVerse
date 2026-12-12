-- Database-level module permissions for custom roles. Additive and idempotent.
-- has_permission(user, module, action) answers from the role_permissions matrix. Built-in administrators
-- keep every permission. has_role(user, 'administrator') again means the built-in role only, so a custom
-- role no longer passes administrator checks; catalogue, users and settings helpers ask has_permission.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.has_permission(user_id uuid, module text, action text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT coalesce(app_private.is_active_student($1) AND $3 IN ('view', 'edit', 'remove') AND (
        ($2 IN ('browse', 'upload', 'review', 'catalogue', 'users', 'settings')
            AND EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = $1 AND r.role_code = 'administrator'))
        OR EXISTS (
            SELECT 1 FROM public.user_roles r
            JOIN public.role_permissions p ON p.role_code = r.role_code
            WHERE r.user_id = $1 AND p.module = $2
              AND CASE $3 WHEN 'view' THEN p.can_view WHEN 'edit' THEN p.can_edit ELSE p.can_remove END)
    ), false);
$$;

-- Same signature as before. A custom role with review view or edit still counts as moderator (scopes and
-- can_moderate_course rely on it). The custom-role administrator branch from 20261212000300 is removed.
CREATE OR REPLACE FUNCTION app_private.has_role(user_id uuid, role_code text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT app_private.is_active_student($1) AND (
        EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = $1 AND r.role_code = $2)
        OR ($2 = 'moderator' AND EXISTS (
            SELECT 1 FROM public.user_roles r
            JOIN public.roles c ON c.code = r.role_code AND NOT c.is_system
            JOIN public.role_permissions p ON p.role_code = r.role_code
            WHERE r.user_id = $1 AND p.module = 'review' AND (p.can_view OR p.can_edit)))
    );
$$;

-- Bodies below match the live definitions; only the permission check changes.
CREATE OR REPLACE FUNCTION app_private.patch_app_setting(actor uuid, setting_key text, new_value jsonb, change_reason text)
 RETURNS public.app_settings
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE s public.app_settings; previous jsonb; raw text; number numeric; token text[];
BEGIN
    PERFORM 1 FROM public.profiles WHERE id=actor FOR UPDATE;
    IF NOT app_private.has_permission(actor,'settings','edit') THEN
        RAISE EXCEPTION 'Settings edit permission required' USING ERRCODE='42501';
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
$function$;

CREATE OR REPLACE FUNCTION app_private.review_support_request(actor uuid, request_uuid uuid, approve boolean, reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE request public.support_requests; requester uuid; verified_domain text;
BEGIN
    IF NOT app_private.has_permission(actor,'users','edit') THEN
        RAISE EXCEPTION 'Users edit permission required' USING ERRCODE='42501';
    END IF;
    IF approve IS NULL OR nullif(btrim(reason),'') IS NULL THEN RAISE EXCEPTION 'Decision and reason required'; END IF;
    -- Same statement fence and profile-before-request order as academic writes.
    PERFORM pg_advisory_xact_lock(689731247);
    SELECT user_id INTO STRICT requester FROM public.support_requests WHERE id=request_uuid;
    PERFORM 1 FROM public.profiles WHERE id=requester FOR UPDATE;
    SELECT * INTO STRICT request FROM public.support_requests WHERE id=request_uuid FOR UPDATE;
    IF request.status <> 'pending' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;
    IF approve AND request.category='school_change' THEN
        SELECT lower(split_part(u.email,'@',2)) INTO verified_domain
        FROM app_private.auth_user(request.user_id) u WHERE u.email_confirmed_at IS NOT NULL;
        IF verified_domain IS DISTINCT FROM request.school_change_domain THEN
            RAISE EXCEPTION 'Requester email domain changed; submit a new school change request';
        END IF;
        PERFORM 1 FROM public.schools s JOIN public.campuses c ON c.id=s.campus_id
            WHERE s.id=request.requested_school_id AND s.is_active AND c.is_active FOR SHARE OF s,c;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active requested school required' USING ERRCODE='23514'; END IF;
        INSERT INTO public.school_change_overrides(request_id,user_id,school_id,email_domain,approved_by,reason)
        VALUES(request.id,request.user_id,request.requested_school_id,verified_domain,actor,btrim(reason));
    ELSIF approve AND request.category='batch_correction' THEN
        UPDATE public.profiles SET admission_year=request.requested_year WHERE id=request.user_id;
    END IF;
    UPDATE public.support_requests SET status=CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
        reviewed_by=actor,reviewed_at=now(),review_reason=btrim(review_support_request.reason) WHERE id=request_uuid;
    INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason,details)
    VALUES(actor,'support_request',request_uuid,CASE WHEN approve THEN 'approved' ELSE 'rejected' END,btrim(reason),
        CASE WHEN request.category='school_change' THEN jsonb_build_object('requested_school_id',request.requested_school_id,
            'school_override_granted',approve) ELSE '{}'::jsonb END);
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.review_catalogue_request(actor uuid, request_uuid uuid, decision text, reason text, resolved_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE request public.catalogue_requests;
BEGIN
    SELECT * INTO STRICT request FROM public.catalogue_requests WHERE id = request_uuid FOR UPDATE;
    IF NOT (
        coalesce(request.status = 'pending_moderator' AND decision IN ('pending_admin', 'rejected')
            AND app_private.has_role(actor, 'moderator')
            AND EXISTS (SELECT 1 FROM public.moderator_scopes s
                        WHERE s.user_id = actor AND s.programme_id = request.programme_id), false)
        OR coalesce(request.status = 'pending_admin' AND decision IN ('approved', 'rejected')
            AND app_private.has_permission(actor, 'catalogue', 'edit'), false)
    ) THEN
        RAISE EXCEPTION 'Invalid catalogue review or reviewer' USING ERRCODE = '42501';
    END IF;
    IF decision = 'rejected' AND nullif(btrim(reason), '') IS NULL THEN
        RAISE EXCEPTION 'A reason is required' USING ERRCODE = '23514';
    END IF;
    UPDATE public.catalogue_requests SET status = decision, reviewed_by = actor, reviewed_at = now(),
        review_reason = nullif(btrim(reason), ''),
        resolved_course_id = CASE WHEN decision = 'approved' AND kind = 'course' THEN resolved_id END,
        resolved_instructor_id = CASE WHEN decision = 'approved' AND kind = 'instructor' THEN resolved_id END,
        resolved_term_id = CASE WHEN decision = 'approved' AND kind = 'term' THEN resolved_id END,
        resolved_resource_type_id = CASE WHEN decision = 'approved' AND kind = 'resource_type' THEN resolved_id END
    WHERE id = request_uuid;
    INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
    VALUES (actor, 'catalogue_request', request_uuid, decision, nullif(btrim(reason), ''));
END;
$function$;

REVOKE ALL ON FUNCTION app_private.has_permission(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_permission(uuid, text, text) TO nustverse_api;
REVOKE ALL ON FUNCTION app_private.has_role(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.has_role(uuid, text) TO nustverse_api;

COMMENT ON FUNCTION app_private.has_permission(uuid, text, text) IS 'Module permission (view, edit, remove) from held roles. Built-in administrator: all. False when not an active student.';
COMMENT ON TABLE public.role_permissions IS 'Per-module view, edit and remove flags. Read by app_private.has_permission and by the API.';
COMMIT;
