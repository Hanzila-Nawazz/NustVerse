-- UPL1-8, CHK1-7, REL3. Files live in object storage; only their metadata lives here.
BEGIN;

CREATE TABLE public.tags (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 60),
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tags_name_key ON public.tags(lower(name));

CREATE TABLE public.resources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    uploader_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    offering_id uuid REFERENCES public.course_offerings(id) ON DELETE RESTRICT,
    resource_type_id uuid REFERENCES public.resource_types(id) ON DELETE RESTRICT,
    title text CHECK (length(title) <= 120),
    description text,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN (
        'draft','processing','pending_review','published','changes_requested','rejected','hidden','archived','check_failed')),
    current_revision_id uuid,
    first_submitted_at timestamptz,
    pending_since timestamptz,
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (status = 'draft' OR (offering_id IS NOT NULL AND resource_type_id IS NOT NULL
        AND title IS NOT NULL AND length(btrim(title)) BETWEEN 5 AND 120 AND current_revision_id IS NOT NULL)),
    CHECK (status <> 'pending_review' OR pending_since IS NOT NULL),
    CHECK (status <> 'published' OR published_at IS NOT NULL)
);
CREATE INDEX resources_uploader_idx ON public.resources(uploader_id, created_at DESC);
CREATE INDEX resources_offering_status_idx ON public.resources(offering_id, status);
CREATE INDEX resources_type_idx ON public.resources(resource_type_id);
CREATE INDEX resources_pending_idx ON public.resources(pending_since, id) WHERE status = 'pending_review';

CREATE TABLE public.resource_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    revision_number integer NOT NULL CHECK (revision_number > 0),
    content_kind text NOT NULL CHECK (content_kind IN ('files','link')),
    link_url text,
    sharing_rights_confirmed_at timestamptz,
    check_status text NOT NULL DEFAULT 'pending' CHECK (check_status IN ('pending','running','passed','failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(resource_id, revision_number),
    UNIQUE(resource_id, id),
    CHECK ((content_kind = 'files' AND link_url IS NULL)
        OR (content_kind = 'link' AND link_url IS NOT NULL AND link_url ~* '^https?://[^/[:space:]]+[^[:space:]]*$'))
);
ALTER TABLE public.resources ADD CONSTRAINT resources_current_revision_fk
FOREIGN KEY(id, current_revision_id) REFERENCES public.resource_revisions(resource_id, id) DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE public.resource_files (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision_id uuid NOT NULL REFERENCES public.resource_revisions(id) ON DELETE CASCADE,
    slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 5),
    original_name text NOT NULL CHECK (length(btrim(original_name)) > 0),
    byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 26214400),
    storage_provider text NOT NULL CHECK (length(btrim(storage_provider)) > 0),
    storage_container text NOT NULL CHECK (length(btrim(storage_container)) > 0),
    object_key text NOT NULL CHECK (length(btrim(object_key)) > 0),
    storage_state text NOT NULL DEFAULT 'quarantine' CHECK (storage_state IN ('quarantine','clean','deleted')),
    upload_completed_at timestamptz,
    detected_format text CHECK (detected_format IN ('pdf','docx','pptx','xlsx','jpg','png','zip')),
    sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    antivirus_result text NOT NULL DEFAULT 'pending' CHECK (antivirus_result IN ('pending','clean','infected','error')),
    check_status text NOT NULL DEFAULT 'pending' CHECK (check_status IN ('pending','running','passed','failed')),
    extracted_text text,
    extracted_pages smallint NOT NULL DEFAULT 0 CHECK (extracted_pages BETWEEN 0 AND 50),
    duplicate_of_file_id uuid REFERENCES public.resource_files(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(revision_id, slot),
    UNIQUE(storage_provider, storage_container, object_key),
    CHECK (check_status <> 'passed' OR (sha256 IS NOT NULL AND detected_format IS NOT NULL
        AND antivirus_result = 'clean' AND storage_state = 'clean' AND upload_completed_at IS NOT NULL)),
    CHECK (extracted_pages = 0 OR detected_format IN ('pdf','docx','pptx')),
    CHECK (duplicate_of_file_id IS NULL OR duplicate_of_file_id <> id)
);

CREATE TABLE public.resource_tags (
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    tag_id uuid NOT NULL REFERENCES public.tags(id) ON DELETE RESTRICT,
    PRIMARY KEY(resource_id, tag_id)
);
CREATE INDEX resource_tags_tag_idx ON public.resource_tags(tag_id);

CREATE FUNCTION app_private.limit_resource_tags() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Remove and add a tag instead of changing its identity'; END IF;
    PERFORM 1 FROM public.resources WHERE id = NEW.resource_id FOR UPDATE;
    IF (SELECT count(*) FROM public.resource_tags WHERE resource_id = NEW.resource_id) >= 5 THEN
        RAISE EXCEPTION 'A resource can have at most five tags' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resource_tags_limit BEFORE INSERT OR UPDATE ON public.resource_tags
FOR EACH ROW EXECUTE FUNCTION app_private.limit_resource_tags();

CREATE TABLE public.upload_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    file_id uuid NOT NULL REFERENCES public.resource_files(id) ON DELETE CASCADE,
    requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
    completed_at timestamptz,
    CHECK (expires_at > created_at AND expires_at <= created_at + interval '10 minutes'),
    CHECK (completed_at IS NULL OR completed_at BETWEEN created_at AND expires_at)
);
CREATE INDEX upload_sessions_file_idx ON public.upload_sessions(file_id);

CREATE TABLE public.upload_daily_usage (
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    upload_date date NOT NULL,
    submission_count integer NOT NULL DEFAULT 0 CHECK (submission_count >= 0),
    PRIMARY KEY(user_id, upload_date)
);

CREATE TABLE public.resource_submissions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    revision_id uuid NOT NULL,
    submitted_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    idempotency_key uuid NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(revision_id),
    FOREIGN KEY(resource_id, revision_id) REFERENCES public.resource_revisions(resource_id,id) ON DELETE CASCADE
);

CREATE TABLE public.file_check_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    revision_id uuid NOT NULL UNIQUE REFERENCES public.resource_revisions(id) ON DELETE CASCADE,
    state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','running','succeeded','failed')),
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
    available_at timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz,
    last_error text,
    completed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (state <> 'running' OR lease_until IS NOT NULL),
    CHECK (state NOT IN ('succeeded','failed') OR completed_at IS NOT NULL)
);
CREATE INDEX file_check_jobs_queue_idx ON public.file_check_jobs(available_at) WHERE state IN ('queued','running');

CREATE TABLE public.file_hash_claims (
    sha256 text PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    file_id uuid NOT NULL UNIQUE REFERENCES public.resource_files(id) ON DELETE CASCADE,
    claimed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.resource_duplicate_flags (
    resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    candidate_resource_id uuid NOT NULL REFERENCES public.resources(id) ON DELETE CASCADE,
    similarity real NOT NULL CHECK (similarity BETWEEN 0.6 AND 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(resource_id, candidate_resource_id),
    CHECK (resource_id <> candidate_resource_id)
);
CREATE INDEX resource_duplicate_flags_candidate_idx ON public.resource_duplicate_flags(candidate_resource_id);

CREATE FUNCTION app_private.validate_file_revision() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE kind text;
BEGIN
    SELECT content_kind INTO kind FROM public.resource_revisions WHERE id = NEW.revision_id;
    IF kind <> 'files' THEN RAISE EXCEPTION 'Link resources cannot contain files' USING ERRCODE='23514'; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resource_files_kind BEFORE INSERT OR UPDATE ON public.resource_files
FOR EACH ROW EXECUTE FUNCTION app_private.validate_file_revision();

-- The SHA primary key arbitrates concurrent claims without a race-prone lookup first.
CREATE FUNCTION app_private.sync_hash_claim(file_uuid uuid) RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE f record;
BEGIN
    SELECT x.*, r.status, r.current_revision_id INTO f
      FROM public.resource_files x JOIN public.resource_revisions v ON v.id=x.revision_id
      JOIN public.resources r ON r.id=v.resource_id WHERE x.id=file_uuid;
    DELETE FROM public.file_hash_claims WHERE file_id=file_uuid;
    IF f.id IS NOT NULL AND f.sha256 IS NOT NULL AND f.antivirus_result='clean'
       AND f.revision_id=f.current_revision_id AND f.status IN ('processing','pending_review','published') THEN
        INSERT INTO public.file_hash_claims(sha256,file_id) VALUES(f.sha256,f.id);
    END IF;
END;
$$;
CREATE FUNCTION app_private.file_hash_changed() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN PERFORM app_private.sync_hash_claim(NEW.id); RETURN NEW; END;
$$;
CREATE TRIGGER resource_files_hash AFTER INSERT OR UPDATE OF sha256,antivirus_result ON public.resource_files
FOR EACH ROW EXECUTE FUNCTION app_private.file_hash_changed();

CREATE FUNCTION app_private.resource_state_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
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
            (OLD.status='archived' AND NEW.status='processing')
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
$$;
CREATE TRIGGER resources_state_guard BEFORE INSERT OR UPDATE ON public.resources
FOR EACH ROW EXECUTE FUNCTION app_private.resource_state_guard();

CREATE FUNCTION app_private.resource_hashes_changed() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE f record;
BEGIN
    FOR f IN SELECT x.id FROM public.resource_files x JOIN public.resource_revisions v ON v.id=x.revision_id WHERE v.resource_id=NEW.id LOOP
        PERFORM app_private.sync_hash_claim(f.id);
    END LOOP;
    RETURN NEW;
END;
$$;
CREATE TRIGGER resources_hash_claims AFTER UPDATE OF status,current_revision_id ON public.resources
FOR EACH ROW EXECUTE FUNCTION app_private.resource_hashes_changed();

CREATE FUNCTION app_private.submit_resource(actor_id uuid, resource_uuid uuid, request_key uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE r public.resources; v public.resource_revisions; existing public.resource_submissions;
        cfg public.platform_settings; usage integer; result uuid; local_day date;
BEGIN
    -- Serialise per-user quota and per-resource submission; retries return the original submission.
    PERFORM 1 FROM public.profiles WHERE id=actor_id FOR UPDATE;
    SELECT * INTO existing FROM public.resource_submissions WHERE idempotency_key=request_key;
    IF existing.id IS NOT NULL THEN
        IF existing.resource_id <> resource_uuid OR existing.submitted_by <> actor_id THEN RAISE EXCEPTION 'Idempotency key already used'; END IF;
        RETURN existing.id;
    END IF;
    IF NOT app_private.is_active_student(actor_id) THEN RAISE EXCEPTION 'Verified complete profile required' USING ERRCODE='42501'; END IF;
    SELECT * INTO STRICT r FROM public.resources WHERE id=resource_uuid FOR UPDATE;
    IF r.uploader_id <> actor_id OR r.status NOT IN ('draft','published','changes_requested','rejected','check_failed','archived') THEN
        RAISE EXCEPTION 'Resource cannot be submitted by this user in this state';
    END IF;
    SELECT * INTO STRICT v FROM public.resource_revisions WHERE id=r.current_revision_id AND resource_id=r.id;
    IF v.sharing_rights_confirmed_at IS NULL THEN RAISE EXCEPTION 'Sharing rights confirmation required'; END IF;
    IF r.offering_id IS NULL OR r.resource_type_id IS NULL OR r.title IS NULL OR length(btrim(r.title)) NOT BETWEEN 5 AND 120 THEN
        RAISE EXCEPTION 'Complete the upload details before submission';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.resource_types WHERE id=r.resource_type_id AND is_active) THEN RAISE EXCEPTION 'Resource type is inactive'; END IF;
    IF v.content_kind='files' AND (NOT EXISTS(SELECT 1 FROM public.resource_files WHERE revision_id=v.id)
        OR EXISTS(SELECT 1 FROM public.resource_files WHERE revision_id=v.id AND upload_completed_at IS NULL)) THEN
        RAISE EXCEPTION 'Complete all file uploads before submission';
    END IF;
    SELECT * INTO STRICT cfg FROM public.platform_settings;
    IF r.first_submitted_at IS NULL THEN
        local_day:=timezone(cfg.upload_timezone,now())::date;
        INSERT INTO public.upload_daily_usage(user_id,upload_date,submission_count) VALUES(actor_id,local_day,1)
        ON CONFLICT(user_id,upload_date) DO UPDATE SET submission_count=public.upload_daily_usage.submission_count+1
        RETURNING submission_count INTO usage;
        IF usage > cfg.daily_upload_limit THEN RAISE EXCEPTION 'Daily upload limit reached'; END IF;
    END IF;
    INSERT INTO public.resource_submissions(resource_id,revision_id,submitted_by,idempotency_key)
    VALUES(r.id,v.id,actor_id,request_key) RETURNING id INTO result;
    UPDATE public.resources SET status='processing',first_submitted_at=coalesce(first_submitted_at,now()) WHERE id=r.id;
    INSERT INTO public.file_check_jobs(revision_id) VALUES(v.id) ON CONFLICT(revision_id) DO NOTHING;
    RETURN result;
END;
$$;

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['tags','resources','resource_revisions','resource_files','resource_tags','upload_sessions',
        'upload_daily_usage','resource_submissions','file_check_jobs','file_hash_claims','resource_duplicate_flags'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC,anon,authenticated,service_role',t);
    END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
