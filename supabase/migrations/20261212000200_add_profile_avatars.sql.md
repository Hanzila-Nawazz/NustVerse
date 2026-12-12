# Profile avatars

Adds three nullable columns to `public.profiles`: `avatar_object_key`, `avatar_content_type` and `avatar_updated_at`. All three are set together or are all NULL.

The object key has the form `<profile id>/<uuid>`. A CHECK requires the first part to equal the row id, so a profile can only reference its own object. The key keeps the `<uuid>/<uuid>` shape that the storage helper and the Kong signed GET route accept. The content type is limited to JPEG, PNG and WebP. The API detects it from the stored bytes and uses it as the response type when it signs a read.

Objects live in a separate private bucket (`STORAGE_AVATAR_BUCKET`, default `avatars`), apart from scanned resource files. Nothing public or long-lived is stored. The existing table grants already cover the new columns, so the migration adds no grants and changes no RLS policy.

The migration is idempotent (`ADD COLUMN IF NOT EXISTS`, drop and recreate of its own constraints). Apply it before deploying the API that reads these columns.
