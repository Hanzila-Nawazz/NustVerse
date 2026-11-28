# `infra/minio/init.sh`

## Purpose
Idempotent POSIX shell bootstrap script executed by the one-shot `minio-init` container in local Docker Compose (`UPL4`, `CHK7`, `RES2`, `SEC5`, `REL2`, `PROJECT_CONTEXT.md`). Waits for the local MinIO S3-compatible server (`minio:9000`) to become reachable, configures the `mc` client alias using root credentials from environment variables, ensures separate private quarantine and clean resource buckets exist, strips all anonymous/public read-write bucket policies (`SEC5`), and configures local lifecycle cleanup and CORS notes so direct browser presigned `PUT` uploads and `GET` previews succeed without exposing private storage.

**Architectural & Contradiction Reconciliation**:
- **Aligns bucket names with `services/pkg/storage/storage.go` (`STORAGE_QUARANTINE_BUCKET` & `STORAGE_CLEAN_BUCKET`)**:
  - The earlier thin stub hardcoded `local/quarantine` and `local/resources`. While `"quarantine"` and `"resources"` remain the canonical local default names (matching `infra/docker-compose.yml` and `services/pkg/minio/client.go`), `init.sh` reads `${STORAGE_QUARANTINE_BUCKET:-quarantine}` and `${STORAGE_CLEAN_BUCKET:-resources}` and verifies the two bucket names are distinct (matching `storage.NewClient` in `services/pkg/storage/storage.go`).
  - Note: in Go storage code, `storage.BucketQuarantine` (`"quarantine"`) and `storage.BucketClean` (`"clean"`) are logical `BucketKind` keys mapped by `MinIOClient.ContainerName` / `AzureBlobClient.ContainerName` to `STORAGE_QUARANTINE_BUCKET` and `STORAGE_CLEAN_BUCKET`.
- **Adds readiness retry & strict POSIX `set -eu` error handling**: Avoids transient race failures if `minio-init` starts right as MinIO opens port `9000`.
- **Enforces storage-provider abstraction (`AGENTS.md`, `PROJECT_CONTEXT.md`)**: In AKS UAE North production, MinIO and `init.sh` are replaced by Azure Blob Storage private containers (`public_access = "none"`, 7-day soft delete per `REL2`), without requiring any relational schema or application code changes.

## Imports / Base Image & Dependencies
- **Container image**: `minio/mc:latest` (or pinned `minio/mc` release in `infra/docker-compose.yml`).
- **Shell interpreter**: `/bin/sh` (`#!/bin/sh`, strict POSIX compatibility for Alpine/BusyBox `mc` image).
- **CLI dependency**: MinIO Client (`mc`) commands `alias set`, `mb --ignore-existing`, `anonymous set none`, and `ls` / `stat`.
- **Upstream service dependency**: `minio` (`minio/minio:latest`) listening on internal Docker bridge port `9000` (`infra/docker-compose.yml`).

## Exports / Script Contents
```sh
#!/bin/sh
set -eu

MINIO_ENDPOINT_URL="${MINIO_ENDPOINT_URL:-http://minio:9000}"
MINIO_ALIAS="${MINIO_ALIAS:-local}"
QUARANTINE_BUCKET="${STORAGE_QUARANTINE_BUCKET:-quarantine}"
CLEAN_BUCKET="${STORAGE_CLEAN_BUCKET:-resources}"

if [ -z "${MINIO_ROOT_USER:-}" ] || [ -z "${MINIO_ROOT_PASSWORD:-}" ]; then
  echo "error: MINIO_ROOT_USER and MINIO_ROOT_PASSWORD must be set" >&2
  exit 1
fi

if [ "$QUARANTINE_BUCKET" = "$CLEAN_BUCKET" ]; then
  echo "error: STORAGE_QUARANTINE_BUCKET and STORAGE_CLEAN_BUCKET must differ" >&2
  exit 1
fi

# Retry alias setup briefly in case MinIO is still finishing HTTP listener startup
attempt=0
max_attempts=15
until mc alias set "$MINIO_ALIAS" "$MINIO_ENDPOINT_URL" "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge "$max_attempts" ]; then
    echo "error: timed out waiting for MinIO at $MINIO_ENDPOINT_URL" >&2
    exit 1
  fi
  sleep 2
done

# Create private buckets idempotently
mc mb --ignore-existing "${MINIO_ALIAS}/${QUARANTINE_BUCKET}"
mc mb --ignore-existing "${MINIO_ALIAS}/${CLEAN_BUCKET}"

# Explicitly revoke any anonymous/public access policies (SEC5, CHK7)
mc anonymous set none "${MINIO_ALIAS}/${QUARANTINE_BUCKET}"
mc anonymous set none "${MINIO_ALIAS}/${CLEAN_BUCKET}"

# Verify both buckets are reachable
mc ls "${MINIO_ALIAS}/${QUARANTINE_BUCKET}" >/dev/null
mc ls "${MINIO_ALIAS}/${CLEAN_BUCKET}" >/dev/null

echo "MinIO buckets initialized: ${QUARANTINE_BUCKET} (quarantine), ${CLEAN_BUCKET} (clean)"
```

## Connections to Other Files
- Executed by the `minio-init` service in `infra/docker-compose.yml` (`depends_on: minio` `condition: service_healthy`; mounts `./minio/init.sh:/init.sh:ro` with `entrypoint: ["/bin/sh", "/init.sh"]`).
- Credentials (`MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`) and bucket variables (`STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`) are supplied via `infra/.env.local` templated in `infra/.env.example`.
- Initialized buckets back `services/pkg/storage/minio.go` (`MinIOClient`), used by:
  - `services/resource/internal/service/upload_service.go` (`PresignUpload` `<= 10m` PUT to `BucketQuarantine`; `StatObject` / `DeleteObject`)
  - `services/resource/internal/service/resource_service.go` (`PresignDownload` `<= 5m` GET from `BucketClean`)
  - `services/worker-file-check/internal/consumer/job_runner.go` (`OpenObject` from `BucketQuarantine`, `PromoteToClean` to `BucketClean`, `DeleteObject` on infected/duplicate/invalid uploads).
- Local MinIO CORS (`MINIO_API_CORS_ALLOW_ORIGIN=http://127.0.0.1:3000,http://localhost:3000`) is configured on the `minio` container in `infra/docker-compose.yml` so direct browser `XMLHttpRequest` `PUT` uploads from `frontend/src/lib/api/client.ts` (`uploadFileToPresignedUrl`) succeed.
- Production Azure counterpart: `services/pkg/storage/azureblob.go` targets pre-provisioned private Azure Blob Storage containers (`quarantine` and `resources` / `clean`) in AKS UAE North.

## Endpoints / Logic Owned
- **Idempotent Bucket Provisioning**:
  - `mc mb --ignore-existing` creates both `${QUARANTINE_BUCKET}` (`quarantine`) and `${CLEAN_BUCKET}` (`resources`) safely across repeated `docker compose up` invocations without failing or overwriting existing objects.
- **Quarantine-vs-Clean Isolation & Private Policy Enforcement (`CHK7`, `SEC5`)**:
  - Validates `QUARANTINE_BUCKET != CLEAN_BUCKET` before creating buckets.
  - Runs `mc anonymous set none` on both buckets on every run so unauthenticated HTTP `GET`/`PUT` requests to MinIO return `403 AccessDenied`; all browser access requires time-bounded AWS SigV4 presigned URLs (`<= 10m` PUT to quarantine for uploads; `<= 5m` GET from clean for published downloads/previews).
- **Readiness Gate for Downstream Services**:
  - Exits `0` only after `mc ls` confirms both buckets exist, allowing `resource`, `moderation-search`, and `worker-file-check` to depend on `minio-init` `service_completed_successfully` in `infra/docker-compose.yml`.

## DB Tables & Columns Touched
- None directly (`init.sh` operates strictly on MinIO object storage).
- Bucket names (`"quarantine"` / `"resources"`) and provider `"minio"` are persisted by `services/resource` into `public.resource_files` (`storage_provider`, `storage_container`, `object_key`, `storage_state`) in `supabase/migrations/20261125000300_create_resource_uploads.sql`.

## Error Handling
- `set -eu` aborts immediately on unset variables or failing `mc` commands.
- Fails with exit code `1` and clear stderr diagnostics if:
  - `MINIO_ROOT_USER` or `MINIO_ROOT_PASSWORD` is missing (never echoes secret values per `SEC8` / `AGENTS.md`).
  - `STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET`.
  - MinIO stays unreachable past 15 attempts (`~30s`).
  - `mc anonymous set none` or `mc ls` fails.

## Config / Env Vars
- `MINIO_ENDPOINT_URL` (optional, default `"http://minio:9000"`)
- `MINIO_ALIAS` (optional, default `"local"`)
- `MINIO_ROOT_USER` (required; e.g. `minioadmin` in local dev via `infra/.env.example`)
- `MINIO_ROOT_PASSWORD` (required; secret in `.env.local`, never printed by script)
- `STORAGE_QUARANTINE_BUCKET` (optional, default `"quarantine"`)
- `STORAGE_CLEAN_BUCKET` (optional, default `"resources"`)

## Test Notes
- **Shell & syntax check**:
  - `sh -n infra/minio/init.sh` exits `0`.
- **Failure-mode checks**:
  - Running with empty `MINIO_ROOT_PASSWORD` or `STORAGE_QUARANTINE_BUCKET=same STORAGE_CLEAN_BUCKET=same` exits `1` without touching MinIO.
- **Compose integration & privacy check (`SEC5`, `CHK7`)**:
  - Run `docker compose up minio minio-init` and verify `minio-init` exits `0`.
  - Re-run `minio-init` a second time and verify idempotent exit `0` without errors.
  - Verify `mc anonymous get local/quarantine` and `mc anonymous get local/resources` both report `none`, and an unauthenticated `curl -i http://127.0.0.1:9000/resources/` returns `403 Forbidden`.
