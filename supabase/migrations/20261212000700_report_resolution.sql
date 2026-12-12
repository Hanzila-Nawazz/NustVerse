-- Moderators can dismiss reports on a resource that stays published.
-- A report is open while resolved_at is NULL. Resolution is recorded once and never reopened.
BEGIN;

ALTER TABLE public.resource_reports
    ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
    ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES public.profiles(id),
    ADD COLUMN IF NOT EXISTS resolution_reason text;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'resource_reports_resolution_complete'
                   AND conrelid = 'public.resource_reports'::regclass) THEN
        ALTER TABLE public.resource_reports ADD CONSTRAINT resource_reports_resolution_complete CHECK (
            (resolved_at IS NULL AND resolved_by IS NULL AND resolution_reason IS NULL)
            OR (resolved_at IS NOT NULL AND resolved_by IS NOT NULL
                AND length(btrim(resolution_reason)) BETWEEN 3 AND 2000));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS resource_reports_open_idx
    ON public.resource_reports(resource_id) WHERE resolved_at IS NULL;

GRANT UPDATE (resolved_at, resolved_by, resolution_reason) ON public.resource_reports TO nustverse_api;

-- Only open reports count toward the auto-hide threshold, so a dismissed batch
-- does not hide the resource again on the next single report.
CREATE OR REPLACE FUNCTION app_private.hide_after_reports() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    IF (SELECT count(*) FROM public.resource_reports WHERE resource_id = NEW.resource_id AND resolved_at IS NULL)
       >= (SELECT report_hide_threshold FROM public.platform_settings)
       AND app_private.setting('moderation.auto_hide')::boolean THEN
        UPDATE public.resources SET status = 'hidden' WHERE id = NEW.resource_id AND status = 'published';
        IF FOUND THEN
            INSERT INTO public.audit_log(entity_type, entity_id, action, reason)
            VALUES ('resource', NEW.resource_id, 'hidden', 'Distinct report threshold reached');
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

COMMIT;
