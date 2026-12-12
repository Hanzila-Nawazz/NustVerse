#!/usr/bin/env bash
# Disposable loopback services only. No existing Supabase instance or volumes are used.
set -euo pipefail
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
pg_name="nustverse-workers-pg-$$"
nats_name="nustverse-workers-nats-$$"
cleanup() { docker rm -f "$pg_name" "$nats_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
# Trust authentication is confined to a temporary loopback listener and synthetic data.
docker run -d --name "$pg_name" -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_DB=nustverse_workers_test -p 127.0.0.1::5432 --mount "type=bind,src=$repo_dir/supabase/migrations,dst=/migrations,readonly" postgres:17.12-alpine >/dev/null
for _ in {1..60}; do
 if docker exec "$pg_name" pg_isready -h 127.0.0.1 -U postgres -d nustverse_workers_test >/dev/null 2>&1; then break; fi
 sleep 0.2
done
docker exec "$pg_name" psql -U postgres -d nustverse_workers_test -v ON_ERROR_STOP=1 -c 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE supabase_auth_admin NOLOGIN;' >/dev/null
prepare_database() {
docker exec -i "$pg_name" psql -U postgres -d nustverse_workers_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz, confirmation_token text, confirmation_sent_at timestamptz, email_change text);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,created_at timestamptz DEFAULT now(),not_after timestamptz);
CREATE TABLE auth.identities(provider_id text,user_id uuid,provider text,identity_data jsonb,created_at timestamptz DEFAULT now());
SQL
docker exec "$pg_name" sh -c 'for migration in /migrations/*.sql; do psql -U postgres -d nustverse_workers_test -v ON_ERROR_STOP=1 -f "$migration" >/dev/null || exit 1; done'
docker exec "$pg_name" psql -U postgres -d nustverse_workers_test -v ON_ERROR_STOP=1 -c 'REVOKE USAGE ON SCHEMA auth FROM nustverse_api,nustverse_scanner,nustverse_notification,nustverse_content_check;'
}
docker run -d --name "$nats_name" -p 127.0.0.1::4222 nats:2.10.26-alpine -js -sd /tmp/jetstream >/dev/null
pg_port=$(docker port "$pg_name" 5432/tcp)
nats_port=$(docker port "$nats_name" 4222/tcp)
export LOCAL_INTEGRATION=true
export WORKER_TEST_DATABASE_URL="postgresql://postgres@${pg_port}/nustverse_workers_test?sslmode=disable"
export WORKER_TEST_NATS_URL="nats://${nats_port}"
export PKG_TEST_NATS_URL="$WORKER_TEST_NATS_URL"
docker exec "$pg_name" createdb -U postgres pkg_test
export PKG_TEST_DATABASE_URL="postgresql://postgres@${pg_port}/pkg_test?sslmode=disable"
(
 cd "$repo_dir/services/pkg"
 profile=$(mktemp /tmp/nustverse-pkg-integration-XXXXXX.cover)
 trap 'rm -f "$profile"' EXIT
 GOWORK=off go test -race -count=1 -coverprofile="$profile" ./...
 GOWORK=off go tool cover -func="$profile" | tail -1
)
for worker in file-check-worker notification-worker; do
 if [[ "$worker" == notification-worker ]]; then
  docker exec "$pg_name" dropdb -U postgres nustverse_workers_test
  for runtime_role in nustverse_api nustverse_scanner nustverse_notification nustverse_content_check; do
   docker exec "$pg_name" dropuser -U postgres "$runtime_role"
  done
  docker exec "$pg_name" createdb -U postgres nustverse_workers_test
 fi
 prepare_database
 (
  cd "$repo_dir/services/$worker"
  GOWORK=off go build ./...
  GOWORK=off go vet ./...
  GOWORK=off go test -race -count=1 -tags=integration -coverprofile="/tmp/nustverse-$worker-integration.cover" ./...
  GOWORK=off go tool cover -func="/tmp/nustverse-$worker-integration.cover" | tail -1
 )
done
