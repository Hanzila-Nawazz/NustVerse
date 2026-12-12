-- CAT5: a moderator checks another student's request and sends it on. Approving and rejecting are the administrator's.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.review_catalogue_request(actor uuid, request_uuid uuid, decision text, reason text, resolved_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE request public.catalogue_requests;
BEGIN
    SELECT * INTO STRICT request FROM public.catalogue_requests WHERE id = request_uuid FOR UPDATE;
    IF NOT (
        coalesce(request.status = 'pending_moderator' AND decision = 'pending_admin'
            AND request.requester_id <> actor
            AND app_private.has_role(actor, 'moderator')
            AND EXISTS (SELECT 1 FROM public.moderator_scopes s
                        WHERE s.user_id = actor AND s.programme_id = request.programme_id), false)
        OR coalesce(request.status IN ('pending_moderator', 'pending_admin') AND decision IN ('approved', 'rejected')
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
COMMIT;
