-- CAT5, MOD1-7, ADM2-4.
BEGIN;

CREATE TABLE public.catalogue_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id uuid NOT NULL REFERENCES public.profiles(id),
    programme_id uuid NOT NULL REFERENCES public.programmes(id),
    kind text NOT NULL CHECK (kind IN ('course','instructor')),
    proposed_name text NOT NULL CHECK (length(btrim(proposed_name)) > 0),
    proposed_code text,
    details text,
    status text NOT NULL DEFAULT 'pending_moderator'
        CHECK (status IN ('pending_moderator','pending_admin','approved','rejected')),
    resolved_course_id uuid REFERENCES public.courses(id),
    resolved_instructor_id uuid REFERENCES public.instructors(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'course' AND resolved_instructor_id IS NULL)
        OR (kind = 'instructor' AND resolved_course_id IS NULL)),
    CHECK ((status = 'approved') = (num_nonnulls(resolved_course_id, resolved_instructor_id) = 1))
);
CREATE INDEX catalogue_requests_queue_idx ON public.catalogue_requests(status, programme_id, created_at);

-- Keep object IDs in the log even if the original records are permanently removed.
CREATE TABLE public.audit_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid,
    entity_type text NOT NULL CHECK (length(btrim(entity_type)) > 0),
    entity_id uuid NOT NULL,
    action text NOT NULL CHECK (length(btrim(action)) > 0),
    reason text,
    details jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON public.audit_log(entity_type, entity_id, created_at DESC);

CREATE FUNCTION app_private.reject_audit_mutation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    RAISE EXCEPTION 'Audit entries cannot be changed or removed';
END;
$$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON public.audit_log
FOR EACH STATEMENT EXECUTE FUNCTION app_private.reject_audit_mutation();

CREATE VIEW public.moderation_queue WITH (security_invoker = true) AS
SELECT r.id AS resource_id, o.course_id, r.pending_since,
       r.pending_since + make_interval(hours => cfg.moderation_escalation_hours) AS escalation_at
FROM public.resources r JOIN public.course_offerings o ON o.id = r.offering_id
CROSS JOIN public.platform_settings cfg
WHERE r.status = 'pending_review';

CREATE FUNCTION app_private.can_moderate_course(actor uuid, course uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT app_private.has_role(actor, 'moderator') AND EXISTS (
        SELECT 1 FROM public.moderator_scopes s
        JOIN public.programme_courses pc ON pc.programme_id = s.programme_id
        WHERE s.user_id = actor AND pc.course_id = course
    );
$$;

CREATE FUNCTION app_private.review_resource(actor uuid, resource_uuid uuid, decision text, reason text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    r public.resources;
    course uuid;
    is_admin boolean := app_private.has_role(actor, 'administrator');
BEGIN
    SELECT * INTO STRICT r FROM public.resources WHERE id = resource_uuid FOR UPDATE;
    SELECT course_id INTO course FROM public.course_offerings WHERE id = r.offering_id;
    IF NOT (is_admin OR app_private.can_moderate_course(actor, course)) THEN
        RAISE EXCEPTION 'Moderator scope required' USING ERRCODE = '42501';
    END IF;
    IF decision IS NULL OR decision NOT IN ('published','changes_requested','rejected','hidden','archived')
       OR NOT ((r.status = 'pending_review' AND decision IN ('published','changes_requested','rejected'))
            OR (r.status = 'published' AND decision IN ('hidden','archived'))
            OR (r.status = 'hidden' AND decision IN ('published','archived'))) THEN
        RAISE EXCEPTION 'Invalid review decision';
    END IF;
    IF (decision = 'published' AND (actor = r.uploader_id OR (r.status = 'hidden' AND NOT is_admin)))
       OR (r.status = 'pending_review' AND NOT is_admin AND EXISTS (
            SELECT 1 FROM public.moderation_queue q WHERE q.resource_id = r.id AND q.escalation_at <= now()
       )) THEN
        RAISE EXCEPTION 'Review requires a different eligible reviewer' USING ERRCODE = '42501';
    END IF;
    IF decision IN ('changes_requested','rejected') AND nullif(btrim(reason),'') IS NULL THEN
        RAISE EXCEPTION 'A reason is required';
    END IF;
    UPDATE public.resources SET status = decision WHERE id = r.id;
    INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason, details)
    VALUES (actor, 'resource', r.id, decision, reason, jsonb_build_object('previous_status', r.status));
END;
$$;

CREATE FUNCTION app_private.review_catalogue_request(
    actor uuid, request_uuid uuid, decision text, reason text, resolved_id uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE request public.catalogue_requests;
BEGIN
    SELECT * INTO STRICT request FROM public.catalogue_requests WHERE id = request_uuid FOR UPDATE;
    IF request.status = 'pending_moderator' AND decision IN ('pending_admin','rejected')
        AND app_private.has_role(actor, 'moderator')
        AND EXISTS (SELECT 1 FROM public.moderator_scopes s
                    WHERE s.user_id = actor AND s.programme_id = request.programme_id) THEN
        NULL;
    ELSIF request.status = 'pending_admin' AND decision IN ('approved','rejected')
        AND app_private.has_role(actor, 'administrator') THEN
        NULL;
    ELSE
        RAISE EXCEPTION 'Invalid catalogue review or reviewer' USING ERRCODE = '42501';
    END IF;
    IF decision = 'rejected' AND nullif(btrim(reason),'') IS NULL THEN
        RAISE EXCEPTION 'A reason is required';
    END IF;
    UPDATE public.catalogue_requests SET status = decision,
        resolved_course_id = CASE WHEN decision = 'approved' AND kind = 'course' THEN resolved_id END,
        resolved_instructor_id = CASE WHEN decision = 'approved' AND kind = 'instructor' THEN resolved_id END
    WHERE id = request_uuid;
    INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
    VALUES (actor, 'catalogue_request', request_uuid, decision, reason);
END;
$$;

ALTER TABLE public.catalogue_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.catalogue_requests, public.audit_log, public.moderation_queue FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
