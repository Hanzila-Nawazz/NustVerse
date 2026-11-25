-- PROF5: preserve request IDs, rows and previous audit references.
BEGIN;

ALTER TABLE public.batch_change_requests RENAME TO support_requests;
ALTER TABLE public.support_requests ADD COLUMN category text NOT NULL DEFAULT 'batch_correction';
ALTER TABLE public.support_requests ALTER COLUMN category DROP DEFAULT;
ALTER TABLE public.support_requests ALTER COLUMN requested_year DROP NOT NULL;
ALTER TABLE public.support_requests ADD CONSTRAINT support_requests_category_check
    CHECK (category IN ('batch_correction', 'account_issue', 'feedback', 'other'));
ALTER TABLE public.support_requests ADD CONSTRAINT support_requests_year_check
    CHECK ((category = 'batch_correction') = (requested_year IS NOT NULL));
ALTER TABLE public.support_requests RENAME CONSTRAINT batch_change_requests_pkey TO support_requests_pkey;
DROP INDEX public.batch_change_requests_pending_key;
CREATE UNIQUE INDEX support_requests_pending_batch_key ON public.support_requests(user_id)
WHERE status = 'pending' AND category = 'batch_correction';

CREATE FUNCTION app_private.review_support_request(actor uuid, request_uuid uuid, approve boolean, reason text)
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
        reviewed_by = actor, reviewed_at = now(), review_reason = reason
    WHERE id = request_uuid;
    INSERT INTO public.audit_log(actor_id, entity_type, entity_id, action, reason)
    VALUES (actor, 'support_request', request_uuid, CASE WHEN approve THEN 'approved' ELSE 'rejected' END, reason);
END;
$$;

DROP FUNCTION app_private.review_batch_change(uuid, uuid, boolean, text);
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
