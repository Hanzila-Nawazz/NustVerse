-- NOTF1-6, REL3. Backend workers relay outbox records and deliver notifications.
BEGIN;

CREATE TABLE public.course_follows (
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    course_id uuid NOT NULL REFERENCES public.courses(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, course_id)
);
CREATE INDEX course_follows_course_idx ON public.course_follows(course_id);

CREATE TABLE public.notification_preferences (
    user_id uuid PRIMARY KEY REFERENCES public.profiles(id),
    email_enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE public.event_outbox (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    topic text NOT NULL,
    entity_id uuid NOT NULL,
    payload jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now(),
    delivered_at timestamptz
);
CREATE INDEX event_outbox_pending_idx ON public.event_outbox(created_at, id) WHERE delivered_at IS NULL;

CREATE TABLE public.notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    event_id uuid NOT NULL REFERENCES public.event_outbox(id),
    kind text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz,
    UNIQUE (user_id, event_id, kind)
);
CREATE INDEX notifications_inbox_idx ON public.notifications(user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON public.notifications(user_id) WHERE read_at IS NULL;

CREATE TABLE public.email_deliveries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    event_id uuid REFERENCES public.event_outbox(id),
    kind text NOT NULL CHECK (kind IN ('changes_requested','rejected','moderator_digest')),
    digest_date date,
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    available_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz,
    last_error text,
    CHECK ((kind = 'moderator_digest' AND digest_date IS NOT NULL AND event_id IS NULL)
        OR (kind <> 'moderator_digest' AND digest_date IS NULL AND event_id IS NOT NULL)),
    UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)
);
CREATE INDEX email_deliveries_pending_idx ON public.email_deliveries(available_at, id) WHERE sent_at IS NULL;

CREATE FUNCTION app_private.enqueue_workflow_event() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF TG_TABLE_NAME = 'resources' THEN
        IF NEW.status IS DISTINCT FROM OLD.status THEN
            INSERT INTO public.event_outbox(topic, entity_id, payload)
            VALUES ('resource.status_changed', NEW.id, jsonb_build_object(
                'from', OLD.status, 'to', NEW.status, 'uploader_id', NEW.uploader_id,
                'offering_id', NEW.offering_id, 'revision_id', NEW.current_revision_id
            ));
        END IF;
    ELSE
        INSERT INTO public.event_outbox(topic, entity_id, payload)
        VALUES ('resource.check_requested', NEW.id, jsonb_build_object('revision_id', NEW.revision_id));
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resources_outbox AFTER UPDATE OF status ON public.resources
FOR EACH ROW EXECUTE FUNCTION app_private.enqueue_workflow_event();
CREATE TRIGGER file_check_jobs_outbox AFTER INSERT ON public.file_check_jobs
FOR EACH ROW EXECUTE FUNCTION app_private.enqueue_workflow_event();

DO $$ DECLARE table_name text; BEGIN
    FOREACH table_name IN ARRAY ARRAY['course_follows','notification_preferences','event_outbox','notifications','email_deliveries'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role', table_name);
    END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
