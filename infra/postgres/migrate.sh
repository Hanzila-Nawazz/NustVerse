#!/bin/sh
set -eu
umask 077
: "${CONTENT_CHECK_DB_PASSWORD:?}"
[ "$PGHOST" = postgres ] && [ "$PGDATABASE" = postgres ]
plan=$(mktemp)
trap 'rm -f "$plan"' EXIT
cat > "$plan" <<'SQL'
SELECT pg_advisory_lock(689731246);
CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY, statements text[], name text);
SQL
for file in /migrations/[0-9]*.sql; do
  name=$(basename "$file" .sql)
  case "$name" in *[!a-zA-Z0-9_]*) echo 'Invalid migration filename' >&2; exit 1 ;; esac
  version=${name%%_*}
  checksum=$(sha256sum "$file" | cut -d ' ' -f 1)
  # Existing migrations each have one explicit outer transaction. Record history before
  # its COMMIT, making schema and ledger atomic without editing the source migration.
  [ "$(grep -c '^BEGIN;$' "$file")" = 1 ]
  [ "$(grep -c '^COMMIT;$' "$file")" = 1 ]
  cat >> "$plan" <<SQL
SELECT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='$version') AS applied \\gset
\\if :applied
DO \$\$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM supabase_migrations.schema_migrations WHERE version='$version' AND encode(sha256(convert_to(statements[1],'UTF8')),'hex')='$checksum') THEN
  RAISE EXCEPTION 'Migration checksum changed: $version';
 END IF;
END \$\$;
\\else
SQL
  sed '/^COMMIT;$/d' "$file" >> "$plan"
  printf "INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES ('%s','%s',ARRAY[\$history_%s\$" "$version" "$name" "$checksum" >> "$plan"
  cat "$file" >> "$plan"
  printf '$history_%s$]);\n' "$checksum" >> "$plan"
  cat >> "$plan" <<SQL
COMMIT;
\\echo Applied $version
\\endif
SQL
done
cat >> "$plan" <<'SQL'
-- Check existence before constructing password statements, so an absent role cannot log a secret.
DO $$ BEGIN
 IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('nustverse_api','nustverse_scanner','nustverse_notification','nustverse_content_check')) <> 4 THEN
  RAISE EXCEPTION 'Runtime role migration required';
 END IF;
END $$;
SET log_statement='none';
SET log_min_error_statement='panic';
\getenv api_password NEXT_DB_PASSWORD
\getenv scan_password FILE_CHECK_DB_PASSWORD
\getenv notification_password NOTIFICATION_DB_PASSWORD
\getenv content_password CONTENT_CHECK_DB_PASSWORD
SELECT format('ALTER ROLE nustverse_api PASSWORD %L', :'api_password') \gexec
SELECT format('ALTER ROLE nustverse_scanner PASSWORD %L', :'scan_password') \gexec
SELECT format('ALTER ROLE nustverse_notification PASSWORD %L', :'notification_password') \gexec
SELECT format('ALTER ROLE nustverse_content_check PASSWORD %L', :'content_password') \gexec
SELECT pg_advisory_unlock(689731246);
SQL
psql -X -q -v ON_ERROR_STOP=1 -f "$plan"
