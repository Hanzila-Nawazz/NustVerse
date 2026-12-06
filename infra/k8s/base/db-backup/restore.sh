#!/bin/sh
set -eu
umask 077

: "${RESTORE_DATABASE_URL:?Set RESTORE_DATABASE_URL to the fresh target}"
archive=${1:?Provide a backup archive}
case "$archive" in
  /*) ;;
  *) archive=$PWD/$archive ;;
esac

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
tar -xzf "$archive" app.dump auth-users.csv migrations.csv counts.csv SHA256SUMS
sha256sum -c SHA256SUMS
pg_restore --data-only --no-owner --no-privileges --file=app-data.sql app.dump

# One transaction, including the foreign key revalidation and count checks.
psql -Xqw -v ON_ERROR_STOP=1 -v VERBOSITY=terse --single-transaction -d "$RESTORE_DATABASE_URL" <<'SQL'
SET LOCAL search_path = pg_catalog, pg_temp;
SET LOCAL lock_timeout = '30s';

CREATE TEMP TABLE backup_migrations (version text PRIMARY KEY);
\copy backup_migrations FROM 'migrations.csv' WITH (FORMAT csv, HEADER MATCH)
CREATE TEMP TABLE backup_counts (
    schema_name text, table_name text, row_count bigint NOT NULL,
    PRIMARY KEY (schema_name, table_name)
);
\copy backup_counts FROM 'counts.csv' WITH (FORMAT csv, HEADER MATCH)

-- Lock tables before checking or changing them. Stop all application and Auth traffic first.
SELECT format('LOCK TABLE %I.%I IN ACCESS EXCLUSIVE MODE', schemaname, tablename)
FROM pg_tables WHERE schemaname IN ('public', 'app_private')
ORDER BY schemaname, tablename
\gexec

DO $preflight$
DECLARE
    table_ref record;
    has_rows boolean;
BEGIN
    IF NOT EXISTS (SELECT FROM backup_migrations)
       OR EXISTS ((SELECT version FROM backup_migrations EXCEPT SELECT version FROM supabase_migrations.schema_migrations)
                   UNION ALL
                  (SELECT version FROM supabase_migrations.schema_migrations EXCEPT SELECT version FROM backup_migrations)) THEN
        RAISE EXCEPTION 'Target migration versions differ from the backup';
    END IF;
    IF NOT EXISTS (SELECT FROM backup_counts WHERE (schema_name, table_name) = ('auth', 'users'))
       OR EXISTS ((SELECT schema_name, table_name FROM backup_counts EXCEPT
                   SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('public', 'app_private')
                       OR (schemaname, tablename) = ('auth', 'users'))
                   UNION ALL
                  (SELECT schemaname, tablename FROM pg_tables WHERE schemaname IN ('public', 'app_private')
                       OR (schemaname, tablename) = ('auth', 'users')
                   EXCEPT SELECT schema_name, table_name FROM backup_counts)) THEN
        RAISE EXCEPTION 'Target table list differs from the backup';
    END IF;

    FOR table_ref IN SELECT schema_name, table_name FROM backup_counts
        WHERE (schema_name, table_name) NOT IN (
            ('public', 'roles'), ('public', 'platform_settings'), ('public', 'app_settings')
        )
    LOOP
        EXECUTE format('SELECT EXISTS (SELECT FROM %I.%I)', table_ref.schema_name, table_ref.table_name)
        INTO has_rows;
        IF has_rows THEN
            RAISE EXCEPTION 'Target has existing rows in %.%', table_ref.schema_name, table_ref.table_name;
        END IF;
    END LOOP;
END
$preflight$;

-- Remove only app-owned foreign keys for the bulk load. Recreating them validates every
-- restored relationship, including profiles to auth.users and cyclic revision references.
CREATE TEMP TABLE app_foreign_keys AS
SELECT n.nspname AS schema_name, t.relname AS table_name, c.conname,
       pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('public', 'app_private') AND c.contype = 'f' AND c.conparentid = 0;
SELECT format('ALTER TABLE %I.%I DROP CONSTRAINT %I', schema_name, table_name, conname)
FROM app_foreign_keys
\gexec

-- Keep trigger modes intact and avoid dispatching outbox or search side effects on replay.
CREATE TEMP TABLE app_triggers AS
SELECT n.nspname AS schema_name, t.relname AS table_name, g.tgname, g.tgenabled
FROM pg_trigger g
JOIN pg_class t ON t.oid = g.tgrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname IN ('public', 'app_private') AND NOT g.tgisinternal AND g.tgenabled <> 'D';
SELECT format('ALTER TABLE %I.%I DISABLE TRIGGER %I', schema_name, table_name, tgname)
FROM app_triggers
\gexec

TRUNCATE public.roles, public.platform_settings, public.app_settings;
\copy auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, invited_at, confirmation_token, recovery_token, email_change_token_new, email_change, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at, phone, phone_confirmed_at, phone_change, phone_change_token, email_change_token_current, email_change_confirm_status, banned_until, reauthentication_token, is_sso_user, deleted_at, is_anonymous) FROM 'auth-users.csv' WITH (FORMAT csv, HEADER MATCH)
-- Rebuild the supported email provider identity from durable user fields.
INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
SELECT id::text, id, jsonb_build_object('sub', id::text, 'email', email,
       'email_verified', email_confirmed_at IS NOT NULL, 'phone_verified', phone_confirmed_at IS NOT NULL),
       'email', last_sign_in_at, created_at, updated_at
FROM auth.users
WHERE deleted_at IS NULL AND email IS NOT NULL
  AND (raw_app_meta_data->>'provider' = 'email' OR raw_app_meta_data->'providers' ? 'email');
\ir app-data.sql

SELECT format('ALTER TABLE %I.%I ADD CONSTRAINT %I %s', schema_name, table_name, conname, definition)
FROM pg_temp.app_foreign_keys
\gexec
SELECT format('ALTER TABLE %I.%I VALIDATE CONSTRAINT %I', schema_name, table_name, conname)
FROM pg_temp.app_foreign_keys
\gexec
SELECT format('ALTER TABLE %I.%I ENABLE %sTRIGGER %I', schema_name, table_name,
              CASE tgenabled WHEN 'R' THEN 'REPLICA ' WHEN 'A' THEN 'ALWAYS ' ELSE '' END, tgname)
FROM pg_temp.app_triggers
\gexec

DO $verify$
DECLARE
    table_ref record;
    actual bigint;
BEGIN
    FOR table_ref IN SELECT * FROM pg_temp.backup_counts LOOP
        EXECUTE format('SELECT count(*) FROM %I.%I', table_ref.schema_name, table_ref.table_name)
        INTO actual;
        IF actual <> table_ref.row_count THEN
            RAISE EXCEPTION 'Row count mismatch for %.% (expected %, got %)',
                table_ref.schema_name, table_ref.table_name, table_ref.row_count, actual;
        END IF;
    END LOOP;
END
$verify$;
SELECT count(*) AS tables_verified FROM pg_temp.backup_counts;
SQL
