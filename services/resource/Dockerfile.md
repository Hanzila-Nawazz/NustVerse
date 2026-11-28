# `services/resource/Dockerfile`

## Purpose
Multi-stage Dockerfile that builds a minimal, static, non-root runtime container image for the `resource` HTTP microservice (`UPL1-8`, `RES1-7`, `MOD5`, `CHK7`, `REL1`, `REL3`, `SEC5`, `SEC8`). Ensures reproducible `go 1.24` builds without CGO, embeds CA certificates and `Asia/Karachi` timezone data, enforces non-root execution, and exposes HTTP + Kubernetes/Docker `/healthz` probes on port `8082`.

**Architectural & Contradiction Reconciliation**:
- **Aligns with canonical `infra/docker/service.Dockerfile` (`SERVICE=resource`, `HEALTH_PORT=8082`) and `services/moderation-search/Dockerfile`**:
  1. **Go toolchain & runtime base image (`golang:1.24-alpine` -> `alpine:3.21`)**: Supersedes the earlier `golang:1.25` + `distroless/static-debian12` mismatch. Matches `go 1.24` in `services/pkg/go.mod` and `infra/docker/service.Dockerfile`, and provides `ca-certificates`, `tzdata` (needed alongside `Asia/Karachi` daily upload quota rules), and `wget` for Docker `HEALTHCHECK` (`http://127.0.0.1:8082/healthz`).
  2. **Canonical build target (`./cmd/server`) & `GOWORK=off` caching**: Compiles `./cmd/server` (`services/resource/cmd/server/main.go`, NOT `./cmd/main.go`), copying `pkg/go.mod`, `pkg/go.sum`, `resource/go.mod`, and `resource/go.sum` first and building with `GOWORK=off` (using `replace github.com/nustverse/nustverse/services/pkg => ../pkg` in `services/resource/go.mod`) rather than depending on `go.work` inside the container.
  3. **Provider-agnostic object storage (`STORAGE_*` vs hardcoded `MINIO_*`, `AGENTS.md`, `PROJECT_CONTEXT.md`)**: Fixes the earlier `MINIO_*` coupling. At runtime `resource` consumes `STORAGE_PROVIDER` (`minio` in local Compose vs `azure_blob` in AKS UAE North) and `STORAGE_*` env variables via `services/pkg/storage/storage.go`.
  4. **Complete runtime dependencies & secret injection (`SEC8`)**: In addition to PostgreSQL, object storage, and NATS JetStream (`OutboxRelay`), `resource` requires runtime network connectivity and TLS CA certs for **Redis** (`middleware.NewVerifier` actor status cache + download/IP rate limits) and **Supabase JWKS**. Runtime secrets are injected by Compose or Kubernetes Secrets at launch — NEVER baked into `ENTRYPOINT` or `ENV` in the image.

## Imports / Base Images & Dependencies
- **Builder stage**: `golang:1.24-alpine` (Go `1.24` static cross/native compilation with `CGO_ENABLED=0`).
- **Runtime stage**: `alpine:3.21` with `ca-certificates` (TLS to hosted Supabase PostgreSQL/JWKS, Azure Cache for Redis, Azure Blob Storage) and `tzdata`.
- **Build context**: `services/` (containing `pkg/` and `resource/`).

## Exports (Build Arguments, Stages & Runtime Entrypoint)
```dockerfile
# syntax=docker/dockerfile:1

ARG VERSION=dev
ARG HEALTH_PORT=8082

# Stage 1: builder — static Go binary compilation
FROM golang:1.24-alpine AS builder
ARG VERSION
WORKDIR /src

# Copy module manifests first for deterministic dependency caching
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY resource/go.mod resource/go.sum ./resource/
WORKDIR /src/resource
RUN GOWORK=off go mod download

# Copy shared pkg and service sources, then compile static binary
WORKDIR /src
COPY pkg/ ./pkg/
COPY resource/ ./resource/
WORKDIR /src/resource
RUN CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath \
    -ldflags "-s -w -X main.version=${VERSION}" \
    -o /out/resource ./cmd/server

# Stage 2: runtime — minimal non-root Alpine image
FROM alpine:3.21 AS runtime
ARG HEALTH_PORT=8082
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -H -u 10001 -s /sbin/nologin nustverse
COPY --from=builder /out/resource /usr/local/bin/resource
USER 10001:10001
ENV PORT=8082 \
    HEALTH_PORT=${HEALTH_PORT}
EXPOSE 8082
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${HEALTH_PORT}/healthz" >/dev/null || exit 1
ENTRYPOINT ["/usr/local/bin/resource"]
```

## Connections to Other Files
- Compiles the entrypoint at `services/resource/cmd/server/main.go` (injecting `var version` and starting both `http.Server` and `events.OutboxRelay`).
- Mirrors `infra/docker/service.Dockerfile` (`SERVICE=resource`, `HEALTH_PORT=8082`) and `services/moderation-search/Dockerfile`.
- Requires `replace github.com/nustverse/nustverse/services/pkg => ../pkg` in `services/resource/go.mod` so `GOWORK=off` resolves shared packages in `services/pkg/`.
- Built and orchestrated locally by `infra/docker-compose.yml` (`resource` service on port `8082`, routed behind Kong in `infra/kong/kong.yml`).
- Deployed and autoscaled in AKS UAE North by `infra/k8s/keda-and-hpa.yml` (`HorizontalPodAutoscaler` min `2` / max `6` at CPU `70%`, `PodDisruptionBudget` `minAvailable: 1`).
- Docker `HEALTHCHECK` and Kubernetes probes target `/healthz` and `/readyz` served by `services/resource/internal/handler/health.go` and `services/pkg/telemetry/health.go`.

## Endpoints / Logic Owned
- **Deterministic Layer Caching**:
  - Downloads module dependencies from `pkg/go.{mod,sum}` and `resource/go.{mod,sum}` before copying `.go` sources so code-only edits skip `go mod download`.
- **Security Hardening (`SEC8`)**:
  - Builds static binary (`CGO_ENABLED=0`, `-trimpath`) stripping build paths and debug symbol bloat (`-s -w`).
  - Runs as unprivileged non-root UID/GID `10001:10001` (`nustverse`), compatible with Kubernetes `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, and `readOnlyRootFilesystem: true`.
  - Contains zero `.env` files, source code, `.git` directories, or Go compiler binaries in the final `runtime` layer.
- **Port & Health Probe Contract**:
  - Exposes `8082` (`PORT=8082`), matching Kong upstream `http://resource:8082`.
  - `HEALTHCHECK` probes `http://127.0.0.1:${HEALTH_PORT}/healthz` every `15s` with `3s` timeout (`start-period=10s`, `retries=3`).

## DB Tables & Columns Touched
None at container build time; stateless HTTP service container (writes no local disk volumes; `OutboxRelay` and handlers interact with PostgreSQL, Redis, NATS JetStream, and object storage at runtime).

## Error Handling
- `docker build` fails immediately (`exit 1`) on missing `go.sum`, `go 1.24` mismatch, invalid build context (e.g., running from `services/resource/` instead of `services/`), or compilation errors.
- At runtime, missing or invalid required env vars (e.g., `DATABASE_URL`, `NATS_URL`, `STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET`, `UPLOAD_URL_TTL > 10m`, `DOWNLOAD_URL_TTL > 5m`) cause `cmd/server/main.go` to exit `1`, while downstream dependency outages return `503` from `GET /readyz`.

## Config / Env Vars
- **Build-time `ARG`s**:
  - `VERSION` (default `dev`; injected into `main.version`)
  - `HEALTH_PORT` (default `8082`)
- **Runtime `ENV` (injected via Compose `.env.local` or Kubernetes Secrets/ConfigMaps — never baked into image)**:
  - Server: `APP_ENV`, `HOST`, `PORT` (`8082`), `LOG_LEVEL`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, `READ_TIMEOUT`, `WRITE_TIMEOUT`, `SHUTDOWN_TIMEOUT`
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - Auth: `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local only), `JWKS_CACHE_TTL`, `STATUS_CACHE_TTL`
  - Redis: `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX`, `RATE_LIMIT_RPM`
  - NATS / Outbox: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`, `OUTBOX_POLL_INTERVAL`, `OUTBOX_BATCH_SIZE`
  - Object Storage (`UPL4`, `RES2`, `SEC5`): `STORAGE_PROVIDER` (`minio` | `azure_blob`), `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`, `UPLOAD_URL_TTL` (`<= 10m`), `DOWNLOAD_URL_TTL` (`<= 5m`)

## Test Notes
- Build verification (`MNT2`):
  - `docker build -f services/resource/Dockerfile --build-arg VERSION=ci-test ./services` exits `0` (equivalent to `infra/docker/service.Dockerfile --build-arg SERVICE=resource --build-arg HEALTH_PORT=8082`).
- Runtime image & probe checks:
  - `docker run --rm --entrypoint id <image>` outputs `uid=10001(nustverse) gid=10001(nustverse)`.
  - Verify `/etc/ssl/certs/ca-certificates.crt` and `/usr/share/zoneinfo/Asia/Karachi` exist in the final stage, and `go`, `.git`, and `.env` are absent.
  - Run with synthetic local PostgreSQL, Redis, MinIO, and NATS and verify `GET http://127.0.0.1:8082/healthz` and `GET http://127.0.0.1:8082/readyz` both return `200 OK` (`{"status":"ok","service":"resource",...}`).
