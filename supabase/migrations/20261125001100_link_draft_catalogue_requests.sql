-- CAT5, UPL6, ADM4: preserve typed choices and review decisions.
BEGIN;

ALTER TABLE public.catalogue_requests
    ADD COLUMN resource_id uuid REFERENCES public.resources(id) ON DELETE SET NULL,
    ADD COLUMN resolved_term_id uuid REFERENCES public.terms(id),
    ADD COLUMN resolved_resource_type_id uuid REFERENCES public.resource_types(id),
    ADD COLUMN reviewed_by uuid REFERENCES public.profiles(id),
    ADD COLUMN reviewed_at timestamptz,
    ADD COLUMN review_reason text;

WITH latest_decisions AS (
    SELECT DISTINCT ON (entity_id) entity_id, actor_id, created_at, reason
    FROM public.audit_log
    WHERE entity_type = 'catalogue_request' AND action IN ('pending_admin', 'approved', 'rejected')
    ORDER BY entity_id, created_at DESC, id DESC
)
UPDATE public.catalogue_requests q SET reviewed_by = a.actor_id,
    reviewed_at = a.created_at, review_reason = a.reason
FROM latest_decisions a WHERE a.entity_id = q.id;

ALTER TABLE public.catalogue_requests
    DROP CONSTRAINT catalogue_requests_kind_check,
    DROP CONSTRAINT catalogue_requests_check,
    DROP CONSTRAINT catalogue_requests_check1,
    ADD CONSTRAINT catalogue_requests_kind_check CHECK (kind IN ('course', 'instructor', 'term', 'resource_type')),
    ADD CONSTRAINT catalogue_requests_resolution_check CHECK (
        num_nonnulls(resolved_course_id, resolved_instructor_id, resolved_term_id, resolved_resource_type_id)
            = CASE WHEN status = 'approved' THEN 1 ELSE 0 END
        AND (resolved_course_id IS NULL OR kind = 'course')
        AND (resolved_instructor_id IS NULL OR kind = 'instructor')
        AND (resolved_term_id IS NULL OR kind = 'term')
        AND (resolved_resource_type_id IS NULL OR kind = 'resource_type')
    ),
    ADD CONSTRAINT catalogue_requests_decline_reason_check
        CHECK (status <> 'rejected' OR nullif(btrim(review_reason), '') IS NOT NULL) NOT VALID;
-- Historic rows with no audit entry can still be preserved. New decisions require reasons.

CREATE INDEX catalogue_requests_resource_idx ON public.catalogue_requests(resource_id)
WHERE resource_id IS NOT NULL;
CREATE UNIQUE INDEX catalogue_requests_open_choice_key ON public.catalogue_requests(resource_id, kind)
WHERE resource_id IS NOT NULL AND status IN ('pending_moderator', 'pending_admin');

CREATE FUNCTION app_private.request_contribution_option(
    actor uuid, resource_uuid uuid, option_kind text, option_name text, option_code text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    contribution public.resources;
    programme uuid;
    request_uuid uuid;
BEGIN
    IF NOT app_private.is_active_student(actor) THEN
        RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE = '42501';
    END IF;
    SELECT * INTO contribution FROM public.resources WHERE id = resource_uuid FOR UPDATE;
    IF NOT FOUND OR contribution.uploader_id <> actor THEN
        RAISE EXCEPTION 'Contribution owner required' USING ERRCODE = '42501';
    END IF;
    IF contribution.status NOT IN ('draft', 'changes_requested') THEN
        RAISE EXCEPTION 'A missing option must be requested from an editable draft';
    END IF;
    SELECT programme_id INTO STRICT programme FROM public.profiles WHERE id = actor;
    INSERT INTO public.catalogue_requests(resource_id, requester_id, programme_id, kind, proposed_name, proposed_code)
    VALUES (resource_uuid, actor, programme, option_kind, btrim(option_name), nullif(btrim(option_code), ''))
    RETURNING id INTO request_uuid;
    RETURN request_uuid;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.review_catalogue_request(
    actor uuid, request_uuid uuid, decision text, reason text, resolved_id uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE request public.catalogue_requests;
BEGIN
    SELECT * INTO STRICT request FROM public.catalogue_requests WHERE id = request_uuid FOR UPDATE;
    IF NOT (
        coalesce(request.status = 'pending_moderator' AND decision IN ('pending_admin', 'rejected')
            AND app_private.has_role(actor, 'moderator')
            AND EXISTS (SELECT 1 FROM public.moderator_scopes s
                        WHERE s.user_id = actor AND s.programme_id = request.programme_id), false)
        OR coalesce(request.status = 'pending_admin' AND decision IN ('approved', 'rejected')
            AND app_private.has_role(actor, 'administrator'), false)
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
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
