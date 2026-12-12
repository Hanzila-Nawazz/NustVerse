-- Flag accounts with too many held uploads or reports. A moderator can ask for a suspension; an administrator decides.
-- Nothing here suspends an account by itself.
BEGIN;

INSERT INTO public.app_settings(key,value_type,value,default_value,min_value,max_value,allowed_values,description)
VALUES
    ('accounts.held_upload_limit','integer','3','3',1,100,NULL,'Uploads held by the content check before an account is flagged'),
    ('accounts.report_limit','integer','5','5',1,1000,NULL,'Different students reporting an account''s uploads before it is flagged'),
    ('accounts.flag_days','integer','90','90',1,365,NULL,'Days that held uploads and reports count towards a flag');

CREATE TABLE public.suspension_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    reason text NOT NULL CHECK (length(btrim(reason)) > 0),
    held_uploads integer NOT NULL CHECK (held_uploads >= 0),
    report_count integer NOT NULL CHECK (report_count >= 0),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
    review_reason text,
    reviewed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (user_id <> requested_by),
    CHECK ((status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL AND review_reason IS NULL)
        OR (status <> 'pending' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL
            AND length(btrim(review_reason)) > 0 AND review_reason IS NOT NULL))
);
CREATE UNIQUE INDEX suspension_requests_pending_key ON public.suspension_requests(user_id) WHERE status = 'pending';
CREATE INDEX suspension_requests_user_idx ON public.suspension_requests(user_id, reviewed_at);
ALTER TABLE public.suspension_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.suspension_requests FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.suspension_requests TO nustverse_api;
CREATE POLICY nustverse_api ON public.suspension_requests TO nustverse_api USING (true) WITH CHECK (true);

-- What counts against each account, one row per resource. An administrator's decision starts the count again.
-- A held upload stops counting once a reviewer publishes it, and a report once a reviewer dismisses it.
CREATE FUNCTION app_private.account_flag_evidence(only_user uuid DEFAULT NULL)
RETURNS TABLE(user_id uuid, resource_id uuid, held boolean, reporters uuid[], last_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
    WITH counted AS (
        SELECT p.id, greatest(
            now() - make_interval(days => app_private.setting('accounts.flag_days')::integer),
            (SELECT max(q.reviewed_at) FROM public.suspension_requests q WHERE q.user_id = p.id),
            (SELECT max(a.created_at) FROM public.audit_log a
             WHERE a.entity_type = 'user' AND a.entity_id = p.id AND a.action = 'unsuspended')) AS since
        FROM public.profiles p
        WHERE p.suspended_at IS NULL AND (only_user IS NULL OR p.id = only_user)
    ), found AS (
        SELECT r.uploader_id, r.id AS resource_id, NULL::uuid AS reporter, (v.content_check ->> 'checked_at')::timestamptz AS at
        FROM public.resource_revisions v JOIN public.resources r ON r.id = v.resource_id JOIN counted c ON c.id = r.uploader_id
        WHERE (v.content_check ->> 'flagged')::boolean AND (v.content_check ->> 'checked_at')::timestamptz > c.since
          AND NOT EXISTS (SELECT 1 FROM public.audit_log a WHERE a.entity_type = 'resource' AND a.entity_id = r.id
              AND a.action = 'published' AND a.created_at >= (v.content_check ->> 'checked_at')::timestamptz)
        UNION ALL
        SELECT r.uploader_id, r.id, t.user_id, t.created_at
        FROM public.resource_reports t JOIN public.resources r ON r.id = t.resource_id JOIN counted c ON c.id = r.uploader_id
        WHERE t.created_at > c.since AND (t.resolved_at IS NULL OR r.status IN ('hidden','archived','rejected'))
    )
    SELECT f.uploader_id, f.resource_id, bool_or(f.reporter IS NULL),
           coalesce(array_agg(DISTINCT f.reporter) FILTER (WHERE f.reporter IS NOT NULL), '{}'), max(f.at)
    FROM found f GROUP BY f.uploader_id, f.resource_id;
$$;

-- Accounts at or over a limit.
CREATE FUNCTION app_private.flagged_accounts(only_user uuid DEFAULT NULL)
RETURNS TABLE(user_id uuid, held_uploads integer, report_count integer, last_flagged_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
    SELECT * FROM (
        SELECT e.user_id, count(DISTINCT e.resource_id) FILTER (WHERE e.held)::integer AS held_uploads,
               count(DISTINCT x.reporter)::integer AS report_count, max(e.last_at)
        FROM app_private.account_flag_evidence(only_user) e
        LEFT JOIN LATERAL unnest(e.reporters) AS x(reporter) ON true
        GROUP BY e.user_id
    ) t
    WHERE t.held_uploads >= app_private.setting('accounts.held_upload_limit')::integer
       OR t.report_count >= app_private.setting('accounts.report_limit')::integer;
$$;

REVOKE ALL ON FUNCTION app_private.account_flag_evidence(uuid), app_private.flagged_accounts(uuid)
    FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_private.account_flag_evidence(uuid), app_private.flagged_accounts(uuid) TO nustverse_api;
COMMIT;
