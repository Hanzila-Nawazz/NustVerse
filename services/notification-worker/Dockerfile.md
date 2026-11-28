# `services/notification-worker/Dockerfile`

## Purpose
Multi-stage Dockerfile that builds a static, non-root runtime container image for the NustVerse notification background worker (`NOTF1-6`, `REL1`, `REL3`, `SEC8`).

**Architectural & Contradiction Reconciliation**:
- Fixes four contradictions in the earlier thin stub:
  1. **Directory consolidation**: `services/worker-notification/` (`cmd/worker/main.go`) and `infra/docker/service.Dockerfile` (`SERVICE=worker-notification`) are the canonical blueprint targets (replacing the earlier `services/notification-worker/` naming used in `docker-compose.yml.md`).
  2. **Runtime base image (`alpine:3.21` vs `distroless/static-debian12`)**: Uses `alpine:3.21` with `ca-certificates` (TLS to Supabase PostgreSQL and STARTTLS/465 SMTP) and **`tzdata`** (explicitly required by `digest.go` for `time.LoadLocation("Asia/Karachi")` daily moderator digests) plus `wget` for Docker `HEALTHCHECK`, matching `infra/docker/service.Dockerfile`.
  3. **Health probe port (`8080` vs "None")**: While it serves no public API behind Kong, `cmd/worker/main.go` runs `telemetry.ServeHealth` on `HEALTH_ADDR=:8080` (`EXPOSE 8080`) for Kubernetes `/healthz` + `/readyz` probes and Docker `HEALTHCHECK`.
  4. **JetStream stream & KEDA scaling**: Consumes durable consumer `worker-notification` on unified stream **`NUSTVERSE_EVENTS`** (`nustverse.resource.status_changed`, NOT `NOTIFICATION_EVENTS`). Per `infra/k8s/keda-and-hpa.yml`, KEDA scales **`minReplicaCount: 1`** (never `0`) to `4` (`lagThreshold: "20"`) so `DigestScheduler` continues sweeping `public.email_deliveries` retries and firing the daily `09:00 Asia/Karachi` moderator digest.

## Imports / Base Images & Dependencies
- **Builder stage**: `golang:1.24-alpine` (matches `go 1.24` in `services/pkg/go.mod` and `infra/docker/service.Dockerfile`).
- **Runtime stage**: `alpine:3.21` with `ca-certificates` and `tzdata`.
- **Build context**: `services/` (referencing `pkg/` and `worker-notification/`—or `notification-worker/` if legacy Compose path is retained).

## Exported Build Arguments, Stages & Runtime Entrypoint
```dockerfile
# syntax=docker/dockerfile:1

ARG VERSION=dev
ARG HEALTH_PORT=8080

# Stage 1: builder — static Go worker compilation
FROM golang:1.24-alpine AS builder
ARG VERSION
WORKDIR /src

# Copy module manifests first for layer caching
COPY pkg/go.mod pkg/go.sum ./pkg/
COPY worker-notification/go.mod worker-notification/go.sum ./worker-notification/
WORKDIR /src/worker-notification
RUN GOWORK=off go mod download

# Copy shared pkg and worker sources, then build static binary
WORKDIR /src
COPY pkg/ ./pkg/
COPY worker-notification/ ./worker-notification/
WORKDIR /src/worker-notification
RUN CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath \
    -ldflags "-s -w -X main.version=${VERSION}" \
    -o /out/worker-notification ./cmd/worker

# Stage 2: runtime — minimal non-root Alpine image with tzdata & CA certs
FROM alpine:3.21 AS runtime
ARG HEALTH_PORT=8080
RUN apk add --no-cache ca-certificates tzdata \
 && adduser -D -H -u 10001 -s /sbin/nologin nustverse
COPY --from=builder /out/worker-notification /usr/local/bin/worker-notification
USER 10001:10001
ENV HEALTH_ADDR=:8080 \
    HEALTH_PORT=${HEALTH_PORT}
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${HEALTH_PORT}/healthz" >/dev/null || exit 1
ENTRYPOINT ["/usr/local/bin/worker-notification"]
```

## Connections to Other Files
- Compiles `services/worker-notification/cmd/worker/main.go` (or aligns with unified `infra/docker/service.Dockerfile` invoked with `SERVICE=worker-notification`, `HEALTH_PORT=8080`).
- Runs `services/worker-notification/internal/consumer/event_handler.go`, `services/worker-notification/internal/scheduler/digest.go`, `services/worker-notification/internal/mailer/smtp.go`, and `services/worker-notification/internal/repository/delivery_repo.go`.
- Exposes `/healthz` and `/readyz` via `telemetry.ServeHealth` in `services/pkg/telemetry/health.go` (readiness checks `postgres` and `nats`).
- Orchestrated locally by `infra/docker-compose.yml` and scaled in AKS by `infra/k8s/keda-and-hpa.yml` (`worker-notification-scaler`, stream `NUSTVERSE_EVENTS`, consumer `worker-notification`).

## Endpoints / Logic Owned
- **Timezone & TLS Support**:
  - Installs `tzdata` so `/usr/share/zoneinfo/Asia/Karachi` resolves reliably for `DigestScheduler` (`NOTF3` daily `09:00` moderator digest) without falling back to UTC.
  - Installs `ca-certificates` for TLS connections to hosted Supabase PostgreSQL (`DB_REQUIRE_TLS=true`) and SMTP over STARTTLS (`587`) or implicit TLS (`465`).
- **Security Hardening (`SEC8`)**:
  - Static binary (`CGO_ENABLED=0`, `-trimpath`) executing as non-root `USER 10001:10001` (`nustverse`), compatible with Kubernetes `runAsNonRoot: true` and `readOnlyRootFilesystem: true`.
  - Contains zero `.env` files, SMTP credentials, or Go build toolchain in the final image.
- **Internal Probe Port**:
  - Exposes `8080` strictly for `/healthz` and `/readyz` inside the Docker/Kubernetes cluster network (never routed publicly through Kong).

## Data / DB Tables & Volumes Touched
- None at image build time; at runtime the running binary reads/writes `public.notifications`, `public.email_deliveries`, `public.notification_preferences`, `public.course_follows`, and reads `public.event_outbox`, `public.moderation_queue`, `public.moderator_scopes`, `public.programme_courses`, `public.user_roles`, `public.profiles`, `auth.users`, `public.resources`, `public.course_offerings`, `public.courses`, and `public.audit_log`.

## Error Handling
- Build fails fast on compilation or missing `go.mod` errors.
- Missing `DATABASE_URL`, `NATS_URL`, `SMTP_HOST`, or `SMTP_FROM_ADDR` causes `cmd/worker/main.go` to exit `1` cleanly at container startup without logging credentials.
- If PostgreSQL or NATS connectivity drops, `/readyz` reports `503 degraded` while `/healthz` remains `200` during transient reconnect backoff.

## Config / Env
- **Build-time `ARG`s**: `VERSION` (default `dev`), `HEALTH_PORT` (default `8080`).
- **Runtime `ENV` (injected via Compose/K8s Secrets, never baked into image)**:
  - Core: `APP_ENV`, `LOG_LEVEL`, `SHUTDOWN_TIMEOUT`, `HEALTH_ADDR` (`:8080`), `APP_BASE_URL`
  - Database: `DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`
  - NATS: `NATS_URL`, `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), `NATS_CONNECT_TIMEOUT`
  - SMTP (`NOTF2`, `NOTF3`): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (secret), `SMTP_FROM_ADDR`, `SMTP_FROM_NAME`, `SMTP_USE_TLS`
  - Worker & Digest Tuning: `WORKER_CONCURRENCY` (default `4`), `NOTIFICATION_ACK_WAIT` (`30s`), `NOTIFICATION_MAX_DELIVER` (`5`), `EMAIL_SWEEP_INTERVAL` (`30s`), `DIGEST_HOUR_LOCAL` (`9`), `DIGEST_CHECK_INTERVAL` (`1m`), `DIGEST_TIMEZONE` (`Asia/Karachi`)

## Test Notes
- Build verification (`MNT2`):
  - `docker build -f services/notification-worker/Dockerfile --build-arg VERSION=ci-test ./services` (or `infra/docker/service.Dockerfile --build-arg SERVICE=worker-notification --build-arg HEALTH_PORT=8080`) exits `0`.
- Container inspection & runtime verification:
  - `docker run --rm --entrypoint id <image>` reports `uid=10001(nustverse) gid=10001(nustverse)`.
  - Verify `/usr/share/zoneinfo/Asia/Karachi` and `/etc/ssl/certs/ca-certificates.crt` exist inside the `runtime` stage and `.env` / `go` binaries do not.
  - Start container with synthetic local Mailpit + PostgreSQL + NATS and verify `GET http://127.0.0.1:8080/healthz` and `/readyz` return `200 OK`.
