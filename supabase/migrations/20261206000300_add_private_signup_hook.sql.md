# Private Supabase signup hook

Register `public.nustverse_before_user_created(jsonb)` as the PostgreSQL Before User Created
hook. It delegates to the existing active-domain lookup and returns an empty object on acceptance
or a Supabase hook error with status 422. Missing emails fail closed. Only Supabase Auth receives
execute permission, and the narrow security-definer function uses an empty search path.
The API's signed HTTP hook remains for private deployments that need it.
