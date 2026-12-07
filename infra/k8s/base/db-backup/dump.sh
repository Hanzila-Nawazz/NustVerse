#!/bin/sh
set -eu
umask 077

trap 'status=$?; if [ "$status" -ne 0 ]; then printf "database-backup status=failed phase=dump exit=%s\n" "$status" >&2; fi' EXIT
: "${BACKUP_DATABASE_URL:?Set BACKUP_DATABASE_URL}"
case "$BACKUP_DATABASE_URL" in
  postgresql://*'?'*|postgresql://*'#'*) exit 2 ;;
  postgresql://*) ;;
  *) exit 2 ;;
esac
# Keep port, TLS and read-only settings under workload control, outside the URL.
if [ "${PGSSLMODE:-}" = verify-full ]; then
  case "$BACKUP_DATABASE_URL" in
    *@*.pooler.supabase.com:5432/postgres) ;;
    *) exit 2 ;;
  esac
  : "${PGSSLROOTCERT:?Set PGSSLROOTCERT}"
fi
export PGOPTIONS='-c default_transaction_read_only=on'
export PGCONNECT_TIMEOUT=15

output=${1:?Provide an absolute archive output path}
case "$output" in
  /*) ;;
  *) exit 2 ;;
esac
work=$(mktemp -d "$(dirname "$output")/.dump.XXXXXX")
trap 'status=$?; rm -rf "$work"; if [ "$status" -ne 0 ]; then printf "database-backup status=failed phase=dump exit=%s\n" "$status" >&2; fi' EXIT
cd "$work"

# Export a single snapshot for the custom archive, Auth rows and verification counts.
# Keep connection/COPY diagnostics private because they can contain user data.
psql -Xqw -v ON_ERROR_STOP=1 -d "$BACKUP_DATABASE_URL" > dump.log 2>&1 <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL row_security = off;
DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM supabase_migrations.schema_migrations) THEN
        RAISE EXCEPTION 'Migration history is empty';
    END IF;
END $$;
SELECT pg_export_snapshot() AS snapshot_id \gset
\setenv BACKUP_SNAPSHOT :snapshot_id
\! pg_dump --no-password --format=custom --compress=gzip:6 --schema=public --schema=app_private --strict-names --lock-wait-timeout=30s --snapshot="$BACKUP_SNAPSHOT" --file=app.dump --dbname="$BACKUP_DATABASE_URL"
\if :SHELL_ERROR
DO $$ BEGIN RAISE EXCEPTION 'Application dump failed'; END $$;
\endif
\copy (SELECT instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, invited_at, '' AS confirmation_token, '' AS recovery_token, '' AS email_change_token_new, '' AS email_change, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at, phone, phone_confirmed_at, '' AS phone_change, '' AS phone_change_token, '' AS email_change_token_current, 0 AS email_change_confirm_status, banned_until, '' AS reauthentication_token, is_sso_user, deleted_at, is_anonymous FROM auth.users ORDER BY id) TO 'auth-users.csv' WITH (FORMAT csv, HEADER true)
\copy (SELECT version FROM supabase_migrations.schema_migrations ORDER BY version) TO 'migrations.csv' WITH (FORMAT csv, HEADER true)
\o counts.csv
SELECT format('COPY (%s ORDER BY 1, 2) TO STDOUT WITH (FORMAT csv, HEADER true)',
              string_agg(format('SELECT %L AS schema_name, %L AS table_name, count(*) AS row_count FROM %I.%I',
                                schemaname, tablename, schemaname, tablename), ' UNION ALL '))
FROM pg_tables
WHERE schemaname IN ('public', 'app_private')
   OR (schemaname, tablename) = ('auth', 'users')
\gexec
\o
COMMIT;
SQL

test -s app.dump
test -s auth-users.csv
test -s migrations.csv
test -s counts.csv
pg_restore --list app.dump > /dev/null
sha256sum app.dump auth-users.csv migrations.csv counts.csv > SHA256SUMS
tar -czf bundle.tar.gz app.dump auth-users.csv migrations.csv counts.csv SHA256SUMS
mv bundle.tar.gz "$output"
printf 'database-backup status=complete phase=dump bytes=%s\n' "$(wc -c < "$output")"
