-- Let administrators restore an archived resource, under the same rules as a hidden one.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.resource_state_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE v public.resource_revisions; f record;
BEGIN
    IF TG_OP='INSERT' AND NEW.status <> 'draft' THEN RAISE EXCEPTION 'Create resources as drafts'; END IF;
    IF TG_OP='UPDATE' THEN
        IF NEW.uploader_id <> OLD.uploader_id THEN RAISE EXCEPTION 'Resource ownership is immutable'; END IF;
        IF NEW.status <> OLD.status AND NOT (
            (OLD.status='draft' AND NEW.status='processing') OR
            (OLD.status='processing' AND NEW.status IN ('pending_review','rejected','check_failed')) OR
            (OLD.status='pending_review' AND NEW.status IN ('published','changes_requested','rejected')) OR
            (OLD.status='published' AND NEW.status IN ('processing','hidden','archived')) OR
            (OLD.status IN ('changes_requested','rejected','check_failed') AND NEW.status='processing') OR
            (OLD.status='hidden' AND NEW.status IN ('published','archived')) OR
            (OLD.status='archived' AND NEW.status IN ('processing','published'))
        ) THEN RAISE EXCEPTION 'Invalid resource transition: % -> %', OLD.status, NEW.status; END IF;
        IF NEW.current_revision_id IS DISTINCT FROM OLD.current_revision_id AND NEW.status NOT IN ('draft','processing') THEN
            RAISE EXCEPTION 'Replacing content requires checks and review';
        END IF;
    END IF;
    IF NEW.status='pending_review' THEN
        IF TG_OP='INSERT' OR OLD.status <> 'pending_review' THEN NEW.pending_since:=now(); END IF;
    ELSE NEW.pending_since:=NULL;
    END IF;
    IF NEW.status IN ('pending_review','published') THEN
        SELECT * INTO v FROM public.resource_revisions WHERE id=NEW.current_revision_id AND resource_id=NEW.id;
        IF v.id IS NULL OR v.check_status <> 'passed' THEN RAISE EXCEPTION 'Checks must pass before review/publication'; END IF;
        IF v.content_kind='files' AND (NOT EXISTS(SELECT 1 FROM public.resource_files WHERE revision_id=v.id)
            OR EXISTS(SELECT 1 FROM public.resource_files WHERE revision_id=v.id AND check_status <> 'passed')) THEN
            RAISE EXCEPTION 'Every attached file must pass checks';
        END IF;
        IF NEW.status='published' THEN NEW.published_at:=coalesce(NEW.published_at,now()); END IF;
    END IF;
    NEW.updated_at:=now();
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION app_private.review_resource(actor uuid, resource_uuid uuid, decision text, reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
            OR (r.status = 'hidden' AND decision IN ('published','archived'))
            OR (r.status = 'archived' AND decision = 'published')) THEN
        RAISE EXCEPTION 'Invalid review decision';
    END IF;
    IF (decision = 'published' AND (actor = r.uploader_id OR (r.status IN ('hidden','archived') AND NOT is_admin)))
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
$function$;
COMMIT;
