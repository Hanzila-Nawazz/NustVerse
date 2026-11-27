-- RES3-6, MOD5.
BEGIN;

CREATE TABLE public.bookmarks (
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, resource_id)
);
CREATE INDEX bookmarks_resource_idx ON public.bookmarks(resource_id);

CREATE TABLE public.helpful_votes (
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, resource_id)
);
CREATE INDEX helpful_votes_resource_idx ON public.helpful_votes(resource_id);

CREATE TABLE public.resource_reports (
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    reason text NOT NULL CHECK (length(btrim(reason)) > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, resource_id)
);
CREATE INDEX resource_reports_resource_idx ON public.resource_reports(resource_id);

CREATE TABLE public.resource_downloads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id),
    file_id uuid NOT NULL REFERENCES public.resource_files(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'),
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '5 minutes')
);
CREATE INDEX resource_downloads_file_idx ON public.resource_downloads(file_id);

CREATE FUNCTION app_private.require_visible_interaction() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NOT app_private.is_active_student(NEW.user_id) THEN
        RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE = '42501';
    END IF;
    -- Serialize reports and moderation for the same resource.
    PERFORM 1 FROM public.resources WHERE id = NEW.resource_id AND status = 'published' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Resource is unavailable' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER bookmarks_visible BEFORE INSERT ON public.bookmarks
FOR EACH ROW EXECUTE FUNCTION app_private.require_visible_interaction();
CREATE TRIGGER helpful_votes_visible BEFORE INSERT ON public.helpful_votes
FOR EACH ROW EXECUTE FUNCTION app_private.require_visible_interaction();
CREATE TRIGGER resource_reports_visible BEFORE INSERT ON public.resource_reports
FOR EACH ROW EXECUTE FUNCTION app_private.require_visible_interaction();

CREATE FUNCTION app_private.hide_after_reports() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF (SELECT count(*) FROM public.resource_reports WHERE resource_id = NEW.resource_id)
       >= (SELECT report_hide_threshold FROM public.platform_settings) THEN
        UPDATE public.resources SET status = 'hidden' WHERE id = NEW.resource_id AND status = 'published';
        IF FOUND THEN
            INSERT INTO public.audit_log(entity_type, entity_id, action, reason)
            VALUES ('resource', NEW.resource_id, 'hidden', 'Distinct report threshold reached');
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resource_reports_auto_hide AFTER INSERT ON public.resource_reports
FOR EACH ROW EXECUTE FUNCTION app_private.hide_after_reports();

CREATE FUNCTION app_private.require_downloadable_file() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF NOT app_private.is_active_student(NEW.user_id) THEN
        RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE = '42501';
    END IF;
    PERFORM 1 FROM public.resource_files f
    JOIN public.resources r ON r.current_revision_id = f.revision_id
    WHERE f.id = NEW.file_id AND r.status = 'published'
        AND f.storage_state = 'clean' AND f.check_status = 'passed'
    FOR SHARE OF r, f;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'File is unavailable' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resource_downloads_available BEFORE INSERT ON public.resource_downloads
FOR EACH ROW EXECUTE FUNCTION app_private.require_downloadable_file();

DO $$ DECLARE table_name text; BEGIN
    FOREACH table_name IN ARRAY ARRAY['bookmarks','helpful_votes','resource_reports','resource_downloads'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role', table_name);
    END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
