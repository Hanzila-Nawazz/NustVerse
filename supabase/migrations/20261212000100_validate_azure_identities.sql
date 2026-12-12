-- Read OAuth identity facts from GoTrue's provider-owned records.
BEGIN;

CREATE FUNCTION app_private.azure_account(account_id uuid)
RETURNS TABLE(policy_error text, verified_at timestamptz)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' ROWS 1 AS $$
    WITH identity AS (
        SELECT i.identity_data, i.created_at, u.email AS account_email,
            i.identity_data->>'email' AS provider_email, count(*) OVER () AS identity_count
        FROM auth.identities i JOIN auth.users u ON u.id = i.user_id
        WHERE i.user_id = account_id AND i.provider = 'azure'
    ), checked AS (
        SELECT *,
            coalesce(identity_count = 1
                AND identity_data #>> '{custom_claims,tid}' = '1511ab2e-502b-4e2d-bd68-f679f549b5a2'
                AND identity_data->>'iss' = 'https://login.microsoftonline.com/1511ab2e-502b-4e2d-bd68-f679f549b5a2/v2.0',
                false) AS tenant_matches,
            coalesce(lower(provider_email) = lower(account_email), false)
                AND coalesce(identity_data->'email_verified' = 'true'::jsonb, false) AS email_verified
        FROM identity
    )
    SELECT CASE
            WHEN NOT tenant_matches THEN 'azure_tenant_not_allowed'
            WHEN NOT app_private.is_allowed_registration_email(provider_email)
                OR NOT app_private.is_allowed_registration_email(account_email) THEN 'email_domain_not_allowed'
            WHEN NOT email_verified THEN 'email_not_verified'
        END,
        CASE WHEN tenant_matches AND email_verified THEN created_at END
    FROM checked
    LIMIT 1;
$$;

ALTER FUNCTION app_private.azure_account(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION app_private.azure_account(uuid)
    FROM PUBLIC, anon, authenticated, service_role, supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app_private.azure_account(uuid) TO nustverse_api;

-- Use the same verification projection for onboarding, school locks and student operations.
CREATE OR REPLACE FUNCTION app_private.auth_user(user_id uuid)
RETURNS TABLE(id uuid, email text, email_confirmed_at timestamptz)
LANGUAGE sql STABLE STRICT SECURITY DEFINER SET search_path = '' ROWS 1 AS $$
    SELECT u.id, u.email::text, coalesce(u.email_confirmed_at,
        (SELECT a.verified_at FROM app_private.azure_account(u.id) a))
    FROM auth.users u
    WHERE u.id = user_id;
$$;

CREATE OR REPLACE FUNCTION app_private.assert_profile_school(actor uuid, programme uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE locked_school uuid; chosen_school uuid; verified_domain text;
BEGIN
    IF programme IS NULL THEN RETURN; END IF;
    SELECT lower(split_part(u.email,'@',2)) INTO verified_domain
    FROM app_private.auth_user(actor) u WHERE u.email_confirmed_at IS NOT NULL;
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

CREATE OR REPLACE FUNCTION app_private.validate_school_change_request() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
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
        FROM app_private.auth_user(NEW.user_id) u WHERE u.email_confirmed_at IS NOT NULL;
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
        FROM app_private.auth_user(request.user_id) u WHERE u.email_confirmed_at IS NOT NULL;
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

COMMIT;
