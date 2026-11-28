# `services/identity-catalogue/Dockerfile`

## Purpose
Multi-stage Dockerfile that builds a static, non-root, minimal runtime container image for the `identity-catalogue` HTTP microservice (`AUTH1-5`, `PROF1-6`, `CAT1-6`, `ADM1-5`, `MOD1`, `REL1`, `SEC3`, `SEC4`, `SEC8`). Ensures reproducible `go 1.24` builds with zero CGO dependencies, embeds CA certificates and timezone data, enforces unprivileged UID `10001` execution, and exposes HTTP and Docker/Kubernetes `/healthz` + `/readyz` probes on port `8081`.

**Architectural & Contradiction Reconciliation**:
- **Aligns with canonical `infra/docker/service.Dockerfile` (`SERVICE=identity-catalogue`, `HEALTH_PORT=8081`), `services/resource/Dockerfile.md`, `services/moderation-search/Dockerfile.md`, and `services/identity-catalogue/go.mod.md`**:
  1. **Go toolchain & runtime base image (`golang:1.24-alpine` -> `alpine:3.21`)**: Supersedes the earlier `golang:1.25-alpine` + `gcr.io/distroless/static-debian12` mismatch. Matches `go 1.24` in `services/identity-catalogue/go.mod` and `services/pkg/go.mod`, and provides `ca-certificates` (for TLS connections to hosted Supabase PostgreSQL/JWKS and Azure Cache for Redis), `tzdata`, non-root user `10001:10001`, and `wget` for Docker `HEALTHCHECK` (`http://127.0.0.1:8081/healthz`).
  2. **Canonical entrypoint (`./cmd/server`) & `GOWORK=off` dependency caching**: Compiles `./cmd/server` (`services/identity-catalogue/cmd/server/main.go`, NOT `./cmd/main.go`), copying `pkg/go.mod`, `pkg/go.sum`, `identity-catalogue/go.mod`, and `identity-catalogue/go.sum` first and building with `GOWORK=off` (using `replace github.com/nustverse/nustverse/services/pkg => ../pkg`) rather than requiring `go.work` inside the container.
  3. **Build context & `main.version` injection**: Uses `services/` as the Docker build context and injects `-X main.version=${VERSION}` read by `services/identity-catalogue/cmd/server/main.go` and reported by `/healthz` and `/readyz`.
  4. **Complete runtime dependencies & secret hygiene (`SEC8`, `config.go.md`)**: Documents all required runtime env vars (`DATABASE_URL`, `SUPABASE_AUTH_HOOK_SECRET`, `SUPABASE_JWKS_URL`, `REDIS_*`, `PORT=8081` with legacy `IC_PORT` fallback) injected via Compose/Kubernetes Secrets (never baked into image layers) and confirms `identity-catalogue` does NOT require `NATS_URL`, `STORAGE_*`, `CLAMAV_*`, or `SMTP_*`.

## Imports / Base Images & Dependencies
- **Builder stage**: `golang:1.24-alpine` (matches `go 1.24` in `services/identity-catalogue/go.mod` and `services/pkg/go.mod`; `CGO_ENABLED=0` static build).
- **Runtime stage**: `alpine:3.21` with `ca-certificates` (TLS to hosted Supabase PostgreSQL/JWKS and Azure Cache for Redis) and `tzdata`.
- **Build context**: `services/` (containing `pkg/` and `identity-catalogue/`).

## Exports (Build Arguments, Stages & Runtime Entrypoint)
```dockerfile
# syntax=docker/dockerfile:1

ARG VERSION=dev
ARG HEALTH_PORT=8081

# Stage 1: builder — static Go binary compilation
FROM golang:1.24-alpine AS builder
ARG VERSION
WORKDIR /src

# Copy module manifests first for deterministic dependency caching
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY identity-catalogue/go.mod identity-catalogue/go.sum ./identity-catalogue/
WORKDIR /src/identity-catalogue
RUN GOWORK=off go mod download

# Copy shared pkg and service sources, then compile static binary
WORKDIR /src
COPY pkg/ ./pkg/
COPY identity-catalogue/ ./identity-catalogue/
WORKDIR /src/identity-catalogue
RUN CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath \
    -ldflags "-s -w -X main.version=${VERSION}" \
    -o /out/identity-catalogue ./cmd/server

# Stage 2: runtime — minimal non-root Alpine image
FROM alpine:3.21 AS runtime
ARG HEALTH_PORT=8081
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -H -u 10001 -s /sbin/nologin nustverse
COPY --from=builder /out/identity-catalogue /usr/local/bin/identity-catalogue
USER 10001:10001
ENV PORT=8081 \
    HEALTH_PORT=${HEALTH_PORT}
EXPOSE 8081
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${HEALTH_PORT}/healthz" >/dev/null || exit 1
ENTRYPOINT ["/usr/local/bin/identity-catalogue"]
```

## Connections to Other Files
- Compiles the entrypoint at `services/identity-catalogue/cmd/server/main.go` (injecting `var version` and starting the Chi HTTP server).
- Mirrors `infra/docker/service.Dockerfile` (`SERVICE=identity-catalogue`, `HEALTH_PORT=8081`), `services/resource/Dockerfile`, and `services/moderation-search/Dockerfile`.
- Depends on `replace github.com/nustverse/nustverse/services/pkg => ../pkg` in `services/identity-catalogue/go.mod` so `GOWORK=off` resolves `services/pkg` cleanly.
- Built and orchestrated locally by `infra/docker-compose.yml` (`identity-catalogue` service on port `8081`, routed behind Kong in `infra/kong/kong.yml`).
- Deployed and horizontally autoscaled in AKS UAE North by `infra/k8s/keda-and-hpa.yml` (`HorizontalPodAutoscaler` `minReplicas: 2`, `maxReplicas: 6`, CPU `70%`, `PodDisruptionBudget` `minAvailable: 1`).
- Docker `HEALTHCHECK` and Kubernetes probes target `/healthz` and `/readyz` served by `services/identity-catalogue/internal/handler/health.go` and `services/pkg/telemetry/health.go`.

## Endpoints / Logic Owned
- **Deterministic Layer Caching**:
  - Downloads module dependencies from `pkg/go.{mod,sum}` and `identity-catalogue/go.{mod,sum}` before copying `.go` source files so code-only changes reuse the downloaded Go module layer.
- **Security Hardening (`SEC8`)**:
  - Produces a static binary (`CGO_ENABLED=0`, `-trimpath`) stripping build-host paths and debug symbol overhead (`-s -w`).
  - Drops privileges to unprivileged UID/GID `10001:10001` (`nustverse`), compatible with Kubernetes `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, and `readOnlyRootFilesystem: true`.
  - Contains zero `.env` files, source trees, `.git` metadata, or Go compiler binaries in the final `runtime` stage.
- **Port & Probe Contract**:
  - Exposes port `8081` (`PORT=8081`), matching Kong upstream `http://identity-catalogue:8081`.
  - `HEALTHCHECK` probes `http://127.0.0.1:${HEALTH_PORT}/healthz` every `15s` with `3s` timeout (`--start-period=10s`, `--retries=3`).

## DB Tables & Columns Touched
- None at container build time; stateless HTTP service container (writes no local disk files or persistent volumes; interacts at runtime with PostgreSQL `public.*`, `auth.users`, `app_private.*`, and Redis).

## Error Handling
- `docker build` fails immediately (`exit 1`) on missing `go.sum`, `go 1.24` toolchain mismatch, invalid build context (e.g., running from `services/identity-catalogue/` instead of `services/`, breaking `COPY pkg/...`), or `./cmd/server` compilation errors.
- At runtime, missing or invalid required env vars (`DATABASE_URL`, `SUPABASE_AUTH_HOOK_SECRET`, `REDIS_ADDR`, JWT config, or missing `DB_REQUIRE_TLS=true`/`REDIS_TLS=true` in `staging`/`production`) cause `cmd/server/main.go` to exit `1`, while downstream PostgreSQL or Redis outages return `503` on `GET /readyz`.

## Config / Env Vars
- **Build-time `ARG`s**:
  - `VERSION` (default `dev`; injected into `main.version` via `-ldflags`)
  - `HEALTH_PORT` (default `8081`)
- **Runtime `ENV` (injected via Compose `.env.local` or Kubernetes Secrets/ConfigMaps — never baked into image)**:
  - Server: `APP_ENV`, `HOST`, `PORT` (`8081`, fallback `IC_PORT`), `LOG_LEVEL`, `CORS_ALLOWED_ORIGINS`, `TRUST_PROXY`, `READ_TIMEOUT`, `WRITE_TIMEOUT`, `SHUTDOWN_TIMEOUT`
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - Auth & Hook (`AUTH1`, `SEC3`): `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`, `SUPABASE_JWT_SECRET` (local only), `SUPABASE_AUTH_HOOK_SECRET` (required), `JWKS_CACHE_TTL`, `STATUS_CACHE_TTL`
  - Redis (`SEC4`): `REDIS_ADDR`, `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_TLS`, `REDIS_KEY_PREFIX`, `RATE_LIMIT_RPM` (`120`)
  - *(Does NOT consume `NATS_URL`, `STORAGE_*`, `MINIO_*`, `CLAMAV_*`, or `SMTP_*`.)*

## Test Notes
- Build verification (`MNT2`):
  - `docker build -f services/identity-catalogue/Dockerfile --build-arg VERSION=ci-test ./services` exits `0` (equivalent to `infra/docker/service.Dockerfile --build-arg SERVICE=identity-catalogue --build-arg HEALTH_PORT=8081`).
- Runtime image & probe checks:
  - `docker run --rm --entrypoint id <image>` outputs `uid=10001(nustverse) gid=10001(nustverse)`.
  - Verify `/etc/ssl/certs/ca-certificates.crt` and `/usr/share/zoneinfo/Asia/Karachi` exist in the final `runtime` layer, and `go`, `.git`, and `.env` are absent.
  - Run container with synthetic local PostgreSQL, Redis, and Auth secrets and verify `GET http://127.0.0.1:8081/healthz` and `GET http://127.0.0.1:8081/readyz` both return `200 OK` (`{"status":"ok","service":"identity-catalogue",...}`).
