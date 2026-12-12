#!/usr/bin/env bash
# Fresh loopback PostgreSQL only. Never targets an existing database.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
pg_name="nustverse-api-pg-$$"
redis_name="nustverse-api-redis-$$"
nats_name="nustverse-api-nats-$$"
cleanup() { docker rm -f "$pg_name" "$redis_name" "$nats_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --name "$pg_name" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=nustverse_api_test -p 127.0.0.1::5432 --mount "type=bind,src=$repo_dir/supabase/migrations,dst=/migrations,readonly" postgres:17.12-alpine >/dev/null
for _ in {1..60}; do
  if docker exec "$pg_name" pg_isready -h 127.0.0.1 -U postgres -d nustverse_api_test >/dev/null 2>&1; then break; fi
  sleep 0.2
done
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role; CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz, confirmation_token text, confirmation_sent_at timestamptz, email_change text);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,created_at timestamptz DEFAULT now(),not_after timestamptz);
CREATE TABLE auth.identities(provider_id text,user_id uuid,provider text,identity_data jsonb,created_at timestamptz DEFAULT now());
SQL
docker exec "$pg_name" sh -c 'for migration in /migrations/*.sql; do psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 -f "$migration" >/dev/null || exit 1; done'
docker exec "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 -c 'REVOKE USAGE ON SCHEMA auth FROM nustverse_api,nustverse_scanner,nustverse_notification,nustverse_content_check;'
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/supabase/tests/domain_school_lock.sql"
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/supabase/tests/private_signup_hook.sql"
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/supabase/tests/auth_email_policy.sql"
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/supabase/tests/azure_identity_policy.sql"
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/supabase/tests/custom_roles.sql"
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/frontend/tests/fixtures/api-core.sql" >/dev/null
docker exec -i "$pg_name" psql -U postgres -d nustverse_api_test -v ON_ERROR_STOP=1 < "$repo_dir/frontend/tests/fixtures/api-features.sql" >/dev/null
pg_port=$(docker port "$pg_name" 5432/tcp)
docker run -d --name "$redis_name" -p 127.0.0.1::6379 redis:7.4.2-alpine >/dev/null
docker run -d --name "$nats_name" -p 127.0.0.1::4222 nats:2.10.26-alpine >/dev/null
export API_TEST_REDIS_URL="redis://$(docker port "$redis_name" 6379/tcp)"
export API_TEST_NATS_URL="nats://$(docker port "$nats_name" 4222/tcp)"
export LOCAL_INTEGRATION=true
export API_OWNER_DATABASE_URL="postgresql://postgres@${pg_port}/nustverse_api_test?sslmode=disable"
api_test_role=${API_TEST_ROLE:-api_fixture}
case "$api_test_role" in api_fixture|nustverse_api) ;; *) echo 'Invalid API_TEST_ROLE' >&2; exit 1 ;; esac
export API_TEST_DATABASE_URL="postgresql://${api_test_role}@${pg_port}/nustverse_api_test?sslmode=disable"
export API_FIXTURE_DATABASE_URL="postgresql://api_fixture@${pg_port}/nustverse_api_test?sslmode=disable"
export API_DENIED_DATABASE_URL="postgresql://api_denied@${pg_port}/nustverse_api_test?sslmode=disable"
cd "$repo_dir/frontend"
if [[ "${API_TEST_COVERAGE:-false}" == true ]]; then
  npm run test:coverage
else
  npm exec -- vitest run tests/integration.test.ts tests/features-integration.test.ts tests/domain-lock-integration.test.ts tests/student-account-integration.test.ts tests/settings-integration.test.ts
fi
