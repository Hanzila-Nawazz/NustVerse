-- Owner decision 2026-11-29: verified institutional domains lock academic school.
BEGIN;

ALTER TABLE public.support_requests
    DROP CONSTRAINT support_requests_category_check,
    ADD COLUMN requested_school_id uuid REFERENCES public.schools(id) ON DELETE RESTRICT,
    ADD COLUMN school_change_domain text,
    ADD CONSTRAINT support_requests_category_check
        CHECK (category IN ('batch_correction','school_change','account_issue','feedback','other')),
    ADD CONSTRAINT support_requests_school_check CHECK (
        (category = 'school_change') = (requested_school_id IS NOT NULL)
        AND (category = 'school_change') = (school_change_domain IS NOT NULL)
    );
CREATE UNIQUE INDEX support_requests_pending_school_key ON public.support_requests(user_id)
    WHERE status = 'pending' AND category = 'school_change';

-- An approval authorizes one school for the verified domain captured at intake.
-- Append only, even to the trusted API. Historical approvals never change silently.
CREATE TABLE public.school_change_overrides (
    request_id uuid PRIMARY KEY REFERENCES public.support_requests(id) ON DELETE RESTRICT,
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE RESTRICT,
    email_domain text NOT NULL,
    approved_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    approved_at timestamptz NOT NULL DEFAULT now(),
    reason text NOT NULL CHECK (length(btrim(reason)) > 0)
);
CREATE INDEX school_change_overrides_lookup_idx
    ON public.school_change_overrides(user_id,email_domain,school_id);
ALTER TABLE public.school_change_overrides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.school_change_overrides FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.school_change_overrides TO nustverse_api;
CREATE POLICY nustverse_api ON public.school_change_overrides FOR SELECT TO nustverse_api USING (true);

CREATE FUNCTION app_private.immutable_school_override() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    RAISE EXCEPTION 'School overrides are immutable' USING ERRCODE = '42501';
END;
$$;
CREATE TRIGGER school_change_overrides_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON public.school_change_overrides
FOR EACH STATEMENT EXECUTE FUNCTION app_private.immutable_school_override();

CREATE FUNCTION app_private.assert_profile_school(actor uuid, programme uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE locked_school uuid; chosen_school uuid; verified_domain text;
BEGIN
    IF programme IS NULL THEN RETURN; END IF;
    SELECT lower(split_part(u.email,'@',2)) INTO verified_domain
    FROM auth.users u WHERE u.id=actor AND u.email_confirmed_at IS NOT NULL;
    SELECT d.school_id INTO locked_school FROM public.allowed_email_domains d WHERE d.domain=verified_domain;
    IF locked_school IS NULL THEN RETURN; END IF;
    SELECT g.school_id INTO chosen_school FROM public.programmes g WHERE g.id=programme;
    IF chosen_school IS NOT NULL AND chosen_school <> locked_school AND NOT EXISTS (
        SELECT 1 FROM public.school_change_overrides o
        WHERE o.user_id=actor AND o.email_domain=verified_domain AND o.school_id=chosen_school
    ) THEN
        RAISE EXCEPTION 'School is locked to verified email domain; submit a school_change support request'
            USING ERRCODE='23514', CONSTRAINT='profiles_email_domain_school_lock';
    END IF;
END;
$$;

-- Serialize academic identity statements before row locks. This also fences domain
-- remaps, programme moves and Auth email confirmation against concurrent profile writes.
CREATE FUNCTION app_private.lock_academic_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(689731247);
    RETURN NULL;
END;
$$;
CREATE TRIGGER profiles_school_lock_statement BEFORE INSERT OR UPDATE OF programme_id ON public.profiles
FOR EACH STATEMENT EXECUTE FUNCTION app_private.lock_academic_identity();
CREATE TRIGGER domains_school_lock_statement BEFORE INSERT OR UPDATE OR DELETE ON public.allowed_email_domains
FOR EACH STATEMENT EXECUTE FUNCTION app_private.lock_academic_identity();
CREATE TRIGGER programmes_school_lock_statement BEFORE UPDATE OF school_id ON public.programmes
FOR EACH STATEMENT EXECUTE FUNCTION app_private.lock_academic_identity();
CREATE TRIGGER auth_school_lock_statement BEFORE UPDATE OF email,email_confirmed_at ON auth.users
FOR EACH STATEMENT EXECUTE FUNCTION app_private.lock_academic_identity();

CREATE FUNCTION app_private.enforce_profile_school() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM app_private.assert_profile_school(NEW.id,NEW.programme_id);
    RETURN NEW;
END;
$$;
CREATE TRIGGER profiles_email_domain_school BEFORE INSERT OR UPDATE OF programme_id ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.enforce_profile_school();

-- Separate wrappers avoid referencing fields absent from a trigger record type.
CREATE FUNCTION app_private.recheck_auth_school() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE programme uuid;
BEGIN
    SELECT programme_id INTO programme FROM public.profiles WHERE id=NEW.id;
    PERFORM app_private.assert_profile_school(NEW.id,programme);
    RETURN NEW;
END;
$$;
CREATE FUNCTION app_private.recheck_programme_school() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p record;
BEGIN
    FOR p IN SELECT id,programme_id FROM public.profiles WHERE programme_id=NEW.id LOOP
        PERFORM app_private.assert_profile_school(p.id,p.programme_id);
    END LOOP;
    RETURN NEW;
END;
$$;
CREATE FUNCTION app_private.recheck_domain_school() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p record;
BEGIN
    FOR p IN SELECT pr.id,pr.programme_id FROM public.profiles pr JOIN auth.users u ON u.id=pr.id
        WHERE lower(split_part(u.email,'@',2))=NEW.domain LOOP
        PERFORM app_private.assert_profile_school(p.id,p.programme_id);
    END LOOP;
    RETURN NEW;
END;
$$;
CREATE TRIGGER auth_email_domain_school AFTER UPDATE OF email,email_confirmed_at ON auth.users
FOR EACH ROW EXECUTE FUNCTION app_private.recheck_auth_school();
CREATE TRIGGER programmes_email_domain_school AFTER UPDATE OF school_id ON public.programmes
FOR EACH ROW EXECUTE FUNCTION app_private.recheck_programme_school();
CREATE TRIGGER domains_email_domain_school AFTER INSERT OR UPDATE OF domain,school_id ON public.allowed_email_domains
FOR EACH ROW EXECUTE FUNCTION app_private.recheck_domain_school();

CREATE FUNCTION app_private.validate_school_change_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE verified_domain text;
BEGIN
    IF TG_OP='UPDATE' THEN
        IF (OLD.category='school_change' OR NEW.category='school_change') AND
            ROW(NEW.user_id,NEW.category,NEW.requested_school_id,NEW.school_change_domain,NEW.reason)
            IS DISTINCT FROM ROW(OLD.user_id,OLD.category,OLD.requested_school_id,OLD.school_change_domain,OLD.reason) THEN
            RAISE EXCEPTION 'School change request details are immutable' USING ERRCODE='23514';
        END IF;
    ELSIF NEW.category='school_change' THEN
        SELECT lower(split_part(u.email,'@',2)) INTO verified_domain
        FROM auth.users u WHERE u.id=NEW.user_id AND u.email_confirmed_at IS NOT NULL;
        IF verified_domain IS NULL THEN RAISE EXCEPTION 'Verified requester required' USING ERRCODE='42501'; END IF;
        NEW.school_change_domain := verified_domain;
        IF NOT EXISTS (SELECT 1 FROM public.schools s JOIN public.campuses c ON c.id=s.campus_id
            WHERE s.id=NEW.requested_school_id AND s.is_active AND c.is_active) THEN
            RAISE EXCEPTION 'Active requested school required' USING ERRCODE='23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER support_school_change_validate BEFORE INSERT OR UPDATE ON public.support_requests
FOR EACH ROW EXECUTE FUNCTION app_private.validate_school_change_request();

-- Narrow definer boundary: the API may read overrides but cannot fabricate grants.
CREATE OR REPLACE FUNCTION app_private.review_support_request(actor uuid, request_uuid uuid, approve boolean, reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE request public.support_requests; requester uuid; verified_domain text;
BEGIN
    IF NOT app_private.has_role(actor,'administrator') THEN
        RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';
    END IF;
    IF approve IS NULL OR nullif(btrim(reason),'') IS NULL THEN RAISE EXCEPTION 'Decision and reason required'; END IF;
    -- Same statement fence and profile-before-request order as academic writes.
    PERFORM pg_advisory_xact_lock(689731247);
    SELECT user_id INTO STRICT requester FROM public.support_requests WHERE id=request_uuid;
    PERFORM 1 FROM public.profiles WHERE id=requester FOR UPDATE;
    SELECT * INTO STRICT request FROM public.support_requests WHERE id=request_uuid FOR UPDATE;
    IF request.status <> 'pending' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;
    IF approve AND request.category='school_change' THEN
        SELECT lower(split_part(u.email,'@',2)) INTO verified_domain
        FROM auth.users u WHERE u.id=request.user_id AND u.email_confirmed_at IS NOT NULL;
        IF verified_domain IS DISTINCT FROM request.school_change_domain THEN
            RAISE EXCEPTION 'Requester email domain changed; submit a new school change request';
        END IF;
        PERFORM 1 FROM public.schools s JOIN public.campuses c ON c.id=s.campus_id
            WHERE s.id=request.requested_school_id AND s.is_active AND c.is_active FOR SHARE OF s,c;
        IF NOT FOUND THEN RAISE EXCEPTION 'Active requested school required' USING ERRCODE='23514'; END IF;
        INSERT INTO public.school_change_overrides(request_id,user_id,school_id,email_domain,approved_by,reason)
        VALUES(request.id,request.user_id,request.requested_school_id,verified_domain,actor,btrim(reason));
    ELSIF approve AND request.category='batch_correction' THEN
        UPDATE public.profiles SET admission_year=request.requested_year WHERE id=request.user_id;
    END IF;
    UPDATE public.support_requests SET status=CASE WHEN approve THEN 'approved' ELSE 'rejected' END,
        reviewed_by=actor,reviewed_at=now(),review_reason=btrim(review_support_request.reason) WHERE id=request_uuid;
    INSERT INTO public.audit_log(actor_id,entity_type,entity_id,action,reason,details)
    VALUES(actor,'support_request',request_uuid,CASE WHEN approve THEN 'approved' ELSE 'rejected' END,btrim(reason),
        CASE WHEN request.category='school_change' THEN jsonb_build_object('requested_school_id',request.requested_school_id,
            'school_override_granted',approve) ELSE '{}'::jsonb END);
END;
$$;

REVOKE ALL ON FUNCTION app_private.assert_profile_school(uuid,uuid), app_private.immutable_school_override(),
    app_private.lock_academic_identity(), app_private.enforce_profile_school(), app_private.recheck_auth_school(),
    app_private.recheck_programme_school(), app_private.recheck_domain_school(),
    app_private.validate_school_change_request(), app_private.review_support_request(uuid,uuid,boolean,text)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.assert_profile_school(uuid,uuid),
    app_private.review_support_request(uuid,uuid,boolean,text) TO nustverse_api;
COMMIT;
