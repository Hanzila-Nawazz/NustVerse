-- Tell a student when their support or catalogue request is approved or rejected.
-- There is one recipient and no email, so the inbox row is written with the decision. The event is stored as
-- already delivered because the NATS relay carries resource events only.
BEGIN;
CREATE FUNCTION app_private.notify_request_decision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE event uuid;
BEGIN
    INSERT INTO public.event_outbox(topic, entity_id, payload, delivered_at)
    VALUES (TG_ARGV[0], NEW.id, jsonb_build_object('from', OLD.status, 'to', NEW.status), now())
    RETURNING id INTO event;
    INSERT INTO public.notifications(user_id, event_id, kind)
    VALUES ((to_jsonb(NEW) ->> TG_ARGV[1])::uuid, event, 'request_' || NEW.status);
    RETURN NULL;
END;
$$;
ALTER FUNCTION app_private.notify_request_decision() OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.notify_request_decision()
    FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;

CREATE TRIGGER support_requests_notify AFTER UPDATE OF status ON public.support_requests
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('approved', 'rejected'))
EXECUTE FUNCTION app_private.notify_request_decision('support_request.decided', 'user_id');
CREATE TRIGGER catalogue_requests_notify AFTER UPDATE OF status ON public.catalogue_requests
FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status IN ('approved', 'rejected'))
EXECUTE FUNCTION app_private.notify_request_decision('catalogue_request.decided', 'requester_id');
COMMIT;
