# `services/moderation-search/Dockerfile`

## Purpose
Multi-stage Dockerfile that builds a static, non-root, minimal runtime container image for the `moderation-search` HTTP microservice (`MOD1-7`, `SRCH1-9`, `NOTF1-6`, `ADM3`, `ADM5`, `REL1`, `SEC8`).

**Architectural & Contradiction Reconciliation**:
- Fixes the earlier stub claim that `moderation-search` has *"No MinIO or NATS dependency—only DB pool needed at runtime"*. Per `services/moderation-search/cmd/server/main.go`, `moderation_service.go`, and `pkg/events/outbox.go`, `moderation-search` requires runtime network connectivity and TLS CA certificates for **PostgreSQL**, **Redis** (rate limiting & actor cache), **NATS JetStream** (`OutboxRelay` publishing `resource.status_changed`), **Supabase JWKS**, and **MinIO / Azure Blob Storage** (`ADM3` permanent admin deletion cleanup).
- Aligns with the canonical parameterized build in `infra/docker/service.Dockerfile` (`SERVICE=moderation-search`, `HEALTH_PORT=8083`, `golang:1.24-alpine` -> `alpine:3.21`), superseding the earlier draft's `golang:1.25` / `distroless` mismatch so `ca-certificates`, `tzdata`, and `wget`-based Docker `HEALTHCHECK` work uniformly across all Go services.

## Imports / Base Images & Dependencies
- **Builder stage**: `golang:1.24-alpine` (matches `go 1.24` in `services/pkg/go.mod` and `infra/docker/service.Dockerfile`; provides Go toolchain without CGO).
- **Runtime stage**: `alpine:3.21` with `ca-certificates` (TLS to hosted Supabase PostgreSQL/JWKS, Azure Cache for Redis, and Azure Blob Storage) and `tzdata`.
- **Build context**: `services/` (or repo root `.` referencing `services/pkg/` and `services/moderation-search/`).

## Exported Build Arguments, Stages & Runtime Entrypoint
```dockerfile
# syntax=docker/dockerfile:1

ARG VERSION=dev
ARG HEALTH_PORT=8083

# Stage 1: builder — static Go binary compilation
FROM golang:1.24-alpine AS builder
ARG VERSION
WORKDIR /src

# Copy module manifests first for deterministic dependency caching
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY moderation-search/go.mod moderation-search/go.sum ./moderation-search/
WORKDIR /src/moderation-search
RUN GOWORK=off go mod download

# Copy shared pkg and service sources, then compile static binary
WORKDIR /src
COPY pkg/ ./pkg/
COPY moderation-search/ ./moderation-search/
WORKDIR /src/moderation-search
RUN CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath \
    -ldflags "-s -w -X main.version=${VERSION}" \
    -o /out/moderation-search ./cmd/server

# Stage 2: runtime — minimal non-root Alpine image
FROM alpine:3.21 AS runtime
ARG HEALTH_PORT=8083
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -H -u 10001 -s /sbin/nologin nustverse
COPY --from=builder /out/moderation-search /usr/local/bin/moderation-search
USER 10001:10001
ENV PORT=8083 \
    HEALTH_PORT=${HEALTH_PORT}
EXPOSE 8083
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${HEALTH_PORT}/healthz" >/dev/null || exit 1
ENTRYPOINT ["/usr/local/bin/moderation-search"]
```

## Connections to Other Files
- Compiles the entrypoint at `services/moderation-search/cmd/server/main.go` (which injects `var version` and runs the HTTP server + `events.OutboxRelay`).
- Mirrors `infra/docker/service.Dockerfile` (`SERVICE=moderation-search`, `HEALTH_PORT=8083`), which is the recommended single parameterized template for CI/CD.
- Built and orchestrated locally by `infra/docker-compose.yml` (`moderation-search` service on port `8083`, routed behind `infra/kong/kong.yml`).
- Deployed and horizontally scaled in AKS by `infra/k8s/keda-and-hpa.yml` (`HorizontalPodAutoscaler` min `2` / max `8` at CPU `65%`, `PodDisruptionBudget` `minAvailable: 1`).
- Docker `HEALTHCHECK` and Kubernetes probes hit `/healthz` and `/readyz` served by `services/moderation-search/internal/handler/health.go` and `services/pkg/telemetry/health.go`.

## Endpoints / Logic Owned
- **Layer Caching & Reproducibility**:
  - Copies `go.mod` / `go.sum` for `services/pkg` and `services/moderation-search` before copying `.go` source files so `go mod download` is cached across application code edits.
  - Builds with `GOWORK=off` (requiring `replace github.com/nustverse/nustverse/services/pkg => ../pkg` in `services/moderation-search/go.mod`) so the container build does not depend on `go.work` at runtime.
- **Security Hardening (`SEC8`)**:
  - Compiles with `CGO_ENABLED=0` and `-trimpath` to eliminate libc dependencies and strip build-machine paths from stack traces.
  - Runs strictly as non-root `USER 10001:10001` (`nustverse`), compatible with Kubernetes `runAsNonRoot: true` and `readOnlyRootFilesystem: true`.
  - Contains zero `.env` files, Go compiler binaries, `.git` metadata, or credentials.
- **Port & Healthcheck Contract**:
  - Exposes `8083` (`PORT=8083`), matching Kong upstream `http://moderation-search:8083`.
  - Probes `http://127.0.0.1:${HEALTH_PORT}/healthz` every `15s` with `3s` timeout (`start-period=10s`, `retries=3`).

## Data / DB Tables & Volumes Touched
- None; stateless HTTP service container (writes no local disk files or persistent volumes).

## Error Handling
- Fails the `docker build` immediately if `go mod download` or `go build ./cmd/server` fails.
- At runtime, missing required secrets/env vars cause `cmd/server/main.go` to exit non-zero (`exit 1`), triggering Docker/K8s restart backoff while `/readyz` returns `503` if PostgreSQL, Redis, or NATS becomes unreachable.

## Config / Env
- **Build-time `ARG`s**:
  - `VERSION` (default `dev`; injected into `main.version` via `-ldflags`).
  - `HEALTH_PORT` (default `8083`).
- **Runtime `ENV` (injected via Compose `.env.local` or Kubernetes Secrets/ConfigMaps—never baked into image)**:
  - Server: `APP_ENV`, `HOST`, `PORT` (`8083`), `LOG_LEVEL`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, `READ_TIMEOUT`, `WRITE_TIMEOUT`, `SHUTDOWN_TIMEOUT`
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - Auth: `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local only), `JWKS_CACHE_TTL`, `STATUS_CACHE_TTL`
  - Redis: `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX`, `RATE_LIMIT_RPM`
  - NATS / Outbox: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`, `OUTBOX_POLL_INTERVAL`, `OUTBOX_BATCH_SIZE`
  - Object Storage (for `ADM3` permanent delete cleanup): `STORAGE_PROVIDER`, `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`
  - Search tuning: `SEARCH_LOG_NO_RESULTS` (default `true`, `SRCH9`/`ADM5`)

## Test Notes
- Build verification (`MNT2`):
  - `docker build -f services/moderation-search/Dockerfile --build-arg VERSION=ci-test ./services` exits `0` (equivalent to `infra/docker/service.Dockerfile --build-arg SERVICE=moderation-search --build-arg HEALTH_PORT=8083`).
- Image inspection & runtime checks:
  - `docker run --rm --entrypoint id <image>` reports `uid=10001(nustverse) gid=10001(nustverse)`.
  - Verify `/etc/ssl/certs/ca-certificates.crt` is present and `go`, `.git`, and `.env` are absent from the final stage.
  - Start container with synthetic env and verify `GET http://127.0.0.1:8083/healthz` returns `200 OK` and `GET /readyz` returns `200 OK` when PostgreSQL, Redis, and NATS are healthy.
