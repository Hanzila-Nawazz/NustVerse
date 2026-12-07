#!/bin/sh
set -eu
# Only the new Compose volume is initialized. Auth owns its real managed schema.
psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE supabase_auth_admin LOGIN NOINHERIT NOCREATEDB NOCREATEROLE;
CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin;
CREATE SCHEMA extensions;
GRANT CREATE ON DATABASE postgres TO supabase_auth_admin;
ALTER ROLE supabase_auth_admin SET search_path=auth,public,extensions;
\getenv auth_password AUTH_DB_PASSWORD
SELECT format('ALTER ROLE supabase_auth_admin PASSWORD %L', :'auth_password') \gexec
SQL
