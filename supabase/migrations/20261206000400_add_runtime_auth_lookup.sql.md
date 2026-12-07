# Hosted runtime Auth lookup

- `app_private.auth_user(user_id uuid)` returns at most one row with `id`, `email` as text, and `email_confirmed_at`. A missing or null ID returns no rows. An existing unconfirmed user returns a row with a null confirmation timestamp.
- Run the lookup as its owner, `postgres`, with an empty search path and a fully qualified Auth table. Grant execution to `nustverse_api` and `nustverse_notification`. Scanner, content-check, and Supabase client roles have no lookup access.
- Keep `app_private.is_active_student(uuid)` as an invoker function. Use the lookup in place of its direct Auth join and preserve its profile and confirmation checks.
- Reuse the roles and their application privileges from the earlier migrations. Reapplying this file replaces the same functions and ACL entries. The legacy managed Auth schema grant can warn on hosted Supabase. This migration issues no grants on Auth objects.
- Replay against real local GoTrue. Revoke runtime usage on `auth` and verify direct reads fail, the exact lookup projection remains available, and the API and notification worker workflows still pass.
