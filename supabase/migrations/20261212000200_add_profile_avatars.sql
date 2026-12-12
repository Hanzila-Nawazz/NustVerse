-- Private profile pictures. Bytes live in the private avatar bucket under <profile id>/<random uuid>;
-- only the API signs short-lived reads. No public bucket or long-lived URL is stored.
BEGIN;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS avatar_object_key text,
    ADD COLUMN IF NOT EXISTS avatar_content_type text,
    ADD COLUMN IF NOT EXISTS avatar_updated_at timestamptz;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS profiles_avatar_object_key_format,
    DROP CONSTRAINT IF EXISTS profiles_avatar_content_type_allowed,
    DROP CONSTRAINT IF EXISTS profiles_avatar_fields_together;

-- The key prefix must be the owning profile, so one account cannot point at another account's object.
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_avatar_object_key_format CHECK (avatar_object_key IS NULL OR (
        avatar_object_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND split_part(avatar_object_key, '/', 1) = id::text)),
    ADD CONSTRAINT profiles_avatar_content_type_allowed CHECK (
        avatar_content_type IS NULL OR avatar_content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    ADD CONSTRAINT profiles_avatar_fields_together CHECK (
        (avatar_object_key IS NULL) = (avatar_content_type IS NULL)
        AND (avatar_object_key IS NULL) = (avatar_updated_at IS NULL));

COMMENT ON COLUMN public.profiles.avatar_object_key IS 'Private avatar-bucket key <profile id>/<uuid>; served only through short-lived signed GET URLs.';
COMMENT ON COLUMN public.profiles.avatar_content_type IS 'Image type verified from the stored bytes; used as the signed response content type.';

-- Existing table-level grants already cover the new columns: nustverse_api SELECT/INSERT/UPDATE,
-- scanner and notification SELECT. Browser roles stay closed and RLS stays enabled.
COMMIT;
