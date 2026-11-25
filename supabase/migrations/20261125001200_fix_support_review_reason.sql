-- Qualify the review reason to distinguish it from the submitted support text.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.review_support_request(actor uuid, request_uuid uuid, approve boolean, reason text)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE request public.support_requests;
BEGIN
    IF NOT app_private.has_role(actor, 'administrator') THEN
        RAISE EXCEPTION 'Administrator required' USING ERRCODE = '42501';
    END IF;
    IF approve IS NULL OR nullif(btrim(reason), '') IS NULL THEN
        RAISE EXCEPTION 'Decision and reason required';
    END IF;
    SELECT * INTO STRICT request FROM public.support_requests WHERE id = request_uuid FOR UPDATE;
    IF request.status <> 'pending' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;
    IF approve AND request.category = 'batch_correction' THEN
        UPDATE public.profiles SET admission_year = request.requested_year WHERE id = request.user_id;
    END IF;
    UPDATE public.support_requests
    SET status = CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
        reviewed_by = actor, reviewed_at = now(), review_reason = btrim(review_support_request.reason)
    WHERE id = request_uuid;
    INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
    VALUES (actor, 'support_request', request_uuid, CASE WHEN approve THEN 'approved' ELSE 'rejected' END, reason);
END;
$$;

COMMIT;
