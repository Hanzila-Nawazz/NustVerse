# `infra/docker/service.Dockerfile`

## Purpose
Parameterized multi-stage Dockerfile building minimal, static, non-root runtime container images for all five NustVerse Go workloads—the three HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`) and the two background workers (`worker-file-check`, `worker-notification`) (`MNT1`, `MNT2`, `REL1`, `SEC8`). Produces reproducible `go 1.24` builds with `CGO_ENABLED=0` and `GOWORK=off`, embeds TLS root CA certificates and `Asia/Karachi` timezone data, runs under unprivileged UID/GID `10001:10001`, and configures Docker `HEALTHCHECK` against `/healthz`.

**Architectural & Contradiction Reconciliation**:
- **Concrete build instructions & single canonical context (`services/`)**: Replaces commented pseudo-instructions and dual-context ambiguity (`services/` vs `.`) with explicit `COPY` / `RUN` steps matching `infra/docker-compose.yml` (`context: ../services`, `dockerfile: ../infra/docker/service.Dockerfile`) and per-service Dockerfiles (`services/identity-catalogue/Dockerfile`, `services/resource/Dockerfile`, `services/moderation-search/Dockerfile`).
- **Canonical worker directory names (`worker-file-check`, `worker-notification`)**: Aligns with `blueprint/CHECKLIST.md`, `infra/k8s/keda-and-hpa.yml`, and `services/go.work` (superseding earlier `file-check-worker` / `notification-worker` draft names).
- **Isolated `GOWORK=off` builds**: Uses each service's `replace github.com/nustverse/nustverse/services/pkg => ../pkg` directive in `go.mod` so building one HTTP service never downloads worker-only dependencies (e.g., `github.com/ledongthuc/pdf` or ClamAV clients).

## Imports / Base Images & Dependencies
- **Builder stage**: `golang:1.24-alpine` (matches `go 1.24` in `services/pkg/go.mod` and `services/go.work`; includes `git` and `ca-certificates`).
- **Runtime stage**: `alpine:3.21` providing:
  - `ca-certificates` (TLS to hosted Supabase PostgreSQL/JWKS, Azure Cache for Redis, Azure Blob Storage, and STARTTLS/465 SMTP).
  - `tzdata` (ensures `time.LoadLocation("Asia/Karachi")` succeeds in `worker-notification` `scheduler/digest.go` and `resource` daily quota logic without falling back to UTC).
  - BusyBox `wget` (built into `alpine:3.21` for Docker `HEALTHCHECK`).
- **Build context**: `services/` (containing `pkg/`, `identity-catalogue/`, `resource/`, `moderation-search/`, `worker-file-check/`, `worker-notification/`).

## Exports (Build Arguments, Stages & Runtime Entrypoint)
```dockerfile
# syntax=docker/dockerfile:1

ARG SERVICE
ARG VERSION=dev
ARG HEALTH_PORT=8080

# Stage 1: builder — isolated static Go 1.24 compilation
FROM golang:1.24-alpine AS builder
ARG SERVICE
ARG VERSION=dev
WORKDIR /src

# Validate required SERVICE build arg early
RUN test -n "${SERVICE}" || (echo "ERROR: SERVICE build-arg is required" >&2 && exit 1)

# Copy module manifests first for deterministic dependency layer caching
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY ${SERVICE}/go.mod ${SERVICE}/go.sum ./${SERVICE}/
WORKDIR /src/${SERVICE}
RUN GOWORK=off GOTOOLCHAIN=local go mod download

# Copy shared pkg and target service source trees
WORKDIR /src
COPY pkg/ ./pkg/
COPY ${SERVICE}/ ./${SERVICE}/
WORKDIR /src/${SERVICE}

# Resolve canonical entrypoint and compile static binary
RUN case "${SERVICE}" in \
      identity-catalogue|resource|moderation-search) CMD_PKG="./cmd/server" ;; \
      worker-file-check|worker-notification) CMD_PKG="./cmd/worker" ;; \
      *) echo "ERROR: unknown SERVICE=${SERVICE}" >&2; exit 1 ;; \
    esac \
 && CGO_ENABLED=0 GOOS=linux GOWORK=off GOTOOLCHAIN=local go build \
      -trimpath \
      -ldflags "-s -w -X main.version=${VERSION}" \
      -o /out/nustverse-service "${CMD_PKG}"

# Stage 2: runtime — minimal non-root Alpine image
FROM alpine:3.21 AS runtime
ARG HEALTH_PORT=8080
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -H -u 10001 -s /sbin/nologin nustverse

COPY --from=builder /out/nustverse-service /usr/local/bin/nustverse-service

USER 10001:10001
ENV HEALTH_PORT=${HEALTH_PORT}
EXPOSE 8080 8081 8082 8083

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${HEALTH_PORT}/healthz" >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/nustverse-service"]
```

## Connections to Other Files
- Invoked by `infra/docker-compose.yml` for all 5 Go workloads with `context: ../services` and `dockerfile: ../infra/docker/service.Dockerfile`:
  - `SERVICE=identity-catalogue`, `HEALTH_PORT=8081` -> builds `services/identity-catalogue/cmd/server/main.go`
  - `SERVICE=resource`, `HEALTH_PORT=8082` -> builds `services/resource/cmd/server/main.go`
  - `SERVICE=moderation-search`, `HEALTH_PORT=8083` -> builds `services/moderation-search/cmd/server/main.go`
  - `SERVICE=worker-file-check`, `HEALTH_PORT=8080` -> builds `services/worker-file-check/cmd/worker/main.go`
  - `SERVICE=worker-notification`, `HEALTH_PORT=8080` -> builds `services/worker-notification/cmd/worker/main.go`
- Relies on `services/pkg/go.mod` (`go 1.24`) and each service's `go.mod` `replace github.com/nustverse/nustverse/services/pkg => ../pkg` (`GOWORK=off`).
- Injects `-X main.version=${VERSION}` into `var version` across all 5 `main.go` entrypoints, surfaced by `services/pkg/telemetry/health.go` on `/healthz` and `/readyz`.
- Mirrors per-service `services/identity-catalogue/Dockerfile`, `services/resource/Dockerfile`, and `services/moderation-search/Dockerfile`.
- Runtime images are deployed to AKS UAE North and scaled by `infra/k8s/keda-and-hpa.yml` (`HPA` + `PDB` + KEDA `ScaledObject`).

## Endpoints / Logic Owned
- **Target Package Dispatch**:
  - Maps `identity-catalogue`, `resource`, and `moderation-search` to `./cmd/server`, and `worker-file-check` and `worker-notification` to `./cmd/worker`; fails build (`exit 1`) if `SERVICE` is empty or unrecognized.
- **Deterministic Dependency Layer Caching**:
  - Copies `pkg/go.{mod,sum}` and `${SERVICE}/go.{mod,sum}` before Go source files so code-only changes reuse the downloaded module layer.
- **Security Hardening (`SEC8`)**:
  - Compiles with `CGO_ENABLED=0` and `-trimpath` (strips local build paths) and `-ldflags "-s -w"` (strips DWARF/symbol tables).
  - Runs as unprivileged UID/GID `10001:10001` (`nustverse`), compatible with Kubernetes `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, and `readOnlyRootFilesystem: true` (note: `worker-file-check` mounts a writable `/tmp` `emptyDir`/`tmpfs` for bounded `<= 25 MiB` `nv-chk-*` scan temp files).
  - Final `runtime` stage excludes Go toolchain binaries, source code, `.git`, and `.env` files.
- **Probe Alignment (`REL1`)**:
  - Docker `HEALTHCHECK` hits `http://127.0.0.1:${HEALTH_PORT}/healthz` (`services/pkg/telemetry/health.go`), while Kubernetes Deployments configure both `/healthz` (liveness) and `/readyz` (readiness/drain) probes (`infra/k8s/keda-and-hpa.yml`).

## DB Tables & Columns Touched
- None; container image build definition only.

## Error Handling
- Empty or unrecognized `ARG SERVICE` fails the `builder` stage immediately (`exit 1`).
- Missing `go.sum` entries, `go 1.24` mismatches, or invoking `docker build` from the wrong build context (e.g., repo root `.` instead of `./services`) fails immediately during `COPY` / `go mod download`.
- At runtime, missing required configuration causes the entrypoint binary to exit `1`; transient dependency failures leave `/healthz` returning `200` and `/readyz` returning `503`.

## Config / Env Vars
- **Build-time `ARG`s**:
  - `SERVICE` (required: `identity-catalogue` | `resource` | `moderation-search` | `worker-file-check` | `worker-notification`)
  - `VERSION` (optional, default `dev`; injected into `main.version`)
  - `HEALTH_PORT` (optional, default `8080`; set to `8081` for `identity-catalogue`, `8082` for `resource`, `8083` for `moderation-search`)
- **Runtime `ENV` baked into image**:
  - `HEALTH_PORT` (used solely by the Docker `HEALTHCHECK` command; Go HTTP services bind `PORT`, and Go workers bind `HEALTH_ADDR`, both injected at runtime via Compose/Kubernetes Secrets/ConfigMaps).
- Never bakes database DSNs, JWT secrets, storage keys, or SMTP passwords into `ARG` or `ENV` (`SEC8`).

## Test Notes
- **Multi-target CI build check (`MNT2`)**:
  - `docker build -f infra/docker/service.Dockerfile --build-arg SERVICE=identity-catalogue --build-arg HEALTH_PORT=8081 ./services`
  - Repeat for `resource` (`8082`), `moderation-search` (`8083`), `worker-file-check` (`8080`), and `worker-notification` (`8080`).
  - Negative check: omit `SERVICE` or pass `SERVICE=unknown` and assert `docker build` exits non-zero.
- **Runtime security & asset verification**:
  - `docker run --rm --entrypoint id <image>` reports `uid=10001(nustverse) gid=10001(nustverse)`.
  - Verify `/usr/share/zoneinfo/Asia/Karachi` and `/etc/ssl/certs/ca-certificates.crt` exist in the runtime stage, and `go`, `.git`, and `.env` are absent.
