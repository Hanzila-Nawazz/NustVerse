-- UPL1. Students may add their own tags while uploading. Each new tag records who created it.
-- Names stay unique case-insensitively through the existing tags_name_key index on lower(name).
BEGIN;

ALTER TABLE public.tags
    ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

-- created_at already exists with DEFAULT now(); keep the default in place for older databases.
ALTER TABLE public.tags ALTER COLUMN created_at SET DEFAULT now();

CREATE INDEX IF NOT EXISTS tags_created_by_idx ON public.tags(created_by) WHERE created_by IS NOT NULL;

COMMENT ON COLUMN public.tags.created_by IS 'Student who created the tag through POST /api/v1/tags; NULL for administrator or seeded tags.';

-- Existing table-level grants already cover the new column: nustverse_api SELECT/INSERT/UPDATE/DELETE,
-- scanner SELECT. Browser roles stay closed and RLS stays enabled.
COMMIT;
