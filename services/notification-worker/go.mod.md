# `services/notification-worker/go.mod`

## Purpose
Go module manifest for the asynchronous notification background worker (`NOTF1-6`, `REL1`, `REL3`, `MNT1`, `SEC8`). Declares the canonical module import path, pins the Go toolchain version to match Alpine builder images, declares direct external dependencies, and wires the local `replace` directive to `services/pkg` so standalone `GOWORK=off` Docker builds resolve shared infrastructure packages deterministically without relying on `go.work`.

**Architectural & Contradiction Reconciliation**:
- **Directory consolidation (`services/notification-worker` vs `services/worker-notification`)**: Per `blueprint/CHECKLIST.md`, `services/notification-worker/Dockerfile.md`, `infra/docker/service.Dockerfile`, and `infra/k8s/keda-and-hpa.yml`, `services/worker-notification/` is the canonical consolidated directory path, while `services/notification-worker/` is the earlier draft path referenced by `services/go.work` and `infra/docker-compose.yml`. Keep `module github.com/nustverse/nustverse/services/notification-worker` aligned here (or `github.com/nustverse/nustverse/services/worker-notification` when consolidated under `services/worker-notification/go.mod`), preserving `go 1.24` and the `../pkg` `replace` directive.
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Canonical module path & `services/pkg` `replace`**: Uses `module github.com/nustverse/nustverse/services/notification-worker` (not `github.com/nustverse/notification-worker`) with `require github.com/nustverse/nustverse/services/pkg v0.0.0` and `replace github.com/nustverse/nustverse/services/pkg => ../pkg` so `GOWORK=off` container builds resolve `services/pkg/{config,db,events,middleware,telemetry}` deterministically.
  2. **Go toolchain version (`go 1.24`)**: Aligns with `golang:1.24-alpine` in `services/notification-worker/Dockerfile` and `infra/docker/service.Dockerfile` (superseding the `go 1.25` placeholder in `services/go.work`).
  3. **Removes `gopkg.in/gomail.v2` and `go.uber.org/zap`**: `services/worker-notification/internal/mailer/smtp.go` renders `html/template` + `text/plain` MIME emails and delivers via standard-library `net/smtp` + `crypto/tls` (supporting STARTTLS `587`, implicit TLS `465`, and local unauthenticated Mailpit), eliminating the abandoned `gomail.v2` dependency. Structured logging uses stdlib `log/slog` via `services/pkg/middleware/logging.go`.
  4. **NATS JetStream & KEDA contract (`NUSTVERSE_EVENTS`, `HEALTH_ADDR=:8080`)**: Consumes durable pull consumer `"worker-notification"` on stream `NUSTVERSE_EVENTS` (`nustverse.resource.status_changed`, NOT `NOTIFICATION_EVENTS`) via `services/pkg/events`, runs `DigestScheduler` (`09:00 Asia/Karachi` + email retry sweep), and serves `/healthz` + `/readyz` on `:8080` (`minReplicaCount: 1`, `maxReplicaCount: 4` in `infra/k8s/keda-and-hpa.yml`).

## Module Definition & Exports
```go
module github.com/nustverse/nustverse/services/notification-worker

go 1.24

require (
	github.com/google/uuid v1.6.0
	github.com/jackc/pgx/v5 v5.7.2
	github.com/nustverse/nustverse/services/pkg v0.0.0
	golang.org/x/sync v0.12.0
)

replace github.com/nustverse/nustverse/services/pkg => ../pkg
```
*(Exact patch versions and cryptographic checksums are locked in `go.sum` during `go mod tidy`.)*

## Imports / Direct & Transitive Dependencies
| Package | Direct / Indirect | Purpose in Notification Worker |
|---|---|---|
| `github.com/nustverse/nustverse/services/pkg` | Direct (`replace ../pkg`) | Shared `config`, `db` (`Pool`, `IsRetryablePGError`), `events` (`Client`, `EnsureStream`, `EnsurePullConsumer`, `ConsumeLoop`), `middleware` (`NewLogger`), and `telemetry` (`Checker`, `ServeHealth`) |
| `github.com/google/uuid` | Direct | Strongly typed `uuid.UUID` keys for `EventEnvelope`, `ResourceContext`, `EmailJob`, `notifications`, and `email_deliveries` |
| `github.com/jackc/pgx/v5` | Direct | `pgx.Tx` and `pgx.ErrNoRows` checks in `DeliveryRepo` (`LoadResourceContext`, `EnqueueEmailDelivery`, `ClaimDueEmailDeliveries`) |
| `golang.org/x/sync` | Direct | `errgroup.WithContext` coordinating the health server, NATS pull consumer workers, and `DigestScheduler` |
| `github.com/nats-io/nats.go` (and `jetstream`) | Indirect (via `services/pkg`) | JetStream pull consumption on stream `NUSTVERSE_EVENTS`, consumer `"worker-notification"` |
| Go stdlib (`net/smtp`, `crypto/tls`, `html/template`, `log/slog`, `time/tzdata`) | Standard library | MIME rendering, STARTTLS/TLS SMTP dispatch, JSON logging, and `Asia/Karachi` digest scheduling |

## Connections to Other Files
- Included in `services/go.work` alongside `./pkg` for local multi-module IDE and workspace testing.
- Depends on `services/pkg/go.mod` via the relative `replace github.com/nustverse/nustverse/services/pkg => ../pkg` directive.
- Copied and downloaded first (`COPY pkg/go.{mod,sum}` and `COPY worker-notification/go.{mod,sum}` -> `RUN GOWORK=off go mod download`) in `services/notification-worker/Dockerfile` and `infra/docker/service.Dockerfile` (`SERVICE=worker-notification`, `HEALTH_PORT=8080`).
- Governs compilation of `services/notification-worker/cmd/main.go` (`services/worker-notification/cmd/worker/main.go`) and internal packages under `internal/config/`, `internal/consumer/` (or `internal/worker/`), `internal/mailer/`, `internal/repository/`, and `internal/scheduler/`.
- Scaled in AKS by `infra/k8s/keda-and-hpa.yml` (`worker-notification-scaler`).

## Endpoints / Logic Owned
- **Module Boundary & Dependency Hygiene**:
  - Isolates asynchronous notification inbox fan-out and SMTP delivery from HTTP user-facing handlers (`identity-catalogue`, `resource`, `moderation-search`) and file-scanning dependencies (`go-clamd`, `pdfcpu`).
  - Does **not** import object storage SDKs (`minio-go/v7`, `azblob`), HTTP routers (`go-chi/chi/v5` directly — health HTTP uses `telemetry.ServeHealth`), Redis (`go-redis/v9`), or JWT libraries (`golang-jwt/jwt/v5`), keeping the compiled worker binary minimal.
- **Standalone Container Build Contract**:
  - `replace github.com/nustverse/nustverse/services/pkg => ../pkg` enables deterministic `CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath -o /out/worker-notification ./cmd/worker` (or `./cmd`) when `services/` is supplied as the Docker build context.
- **Internal Probe Port**:
  - Exposes no public Kong-routed API; binds `HEALTH_ADDR` (default `:8080`, `HEALTH_PORT=8080`) strictly for internal Docker `HEALTHCHECK` and Kubernetes `/healthz` + `/readyz` probes.

## DB Tables & Columns Touched
- None directly (Go module manifest only); governs the worker binary that reads/writes `public.notifications`, `public.email_deliveries`, `public.notification_preferences`, `public.course_follows`, `public.moderator_scopes`, `public.programme_courses`, `public.user_roles`, `public.profiles`, `auth.users`, `public.resources`, `public.course_offerings`, `public.courses`, `public.moderation_queue`, `public.event_outbox`, and `public.audit_log`.

## Error Handling
- Missing `go.sum` entries, `go` toolchain mismatches (`< 1.24`), or building with the wrong Docker context (e.g. `services/notification-worker/` instead of `services/`, breaking `../pkg`) fails `go mod download` / `go build` immediately (`exit 1`).
- Keeps `gopkg.in/gomail.v2` and `go.uber.org/zap` excluded so `go vet` / CI dependency checks fail if legacy stub imports are accidentally reintroduced.

## Config / Env Vars
- Build/toolchain flags: `GOWORK=off` (Docker/CI), `CGO_ENABLED=0`, `GOOS=linux`, `GOPROXY`.
- Runtime probe address associated with this worker module: `HEALTH_ADDR=:8080` (`HEALTH_PORT=8080`), with `DATABASE_URL`, `NATS_URL`, `SMTP_*`, `WORKER_CONCURRENCY`, and `DIGEST_*` documented in `services/notification-worker/internal/config/config.go.md`.

## Test Notes
- Module & build verification (`MNT2`):
  - `cd services/notification-worker && GOWORK=off go mod verify` (or `services/worker-notification`) exits `0`.
  - `GOWORK=off go vet ./...` and `GOWORK=off go test ./...` succeed without `services/go.work`.
  - `go list -m all` confirms `gopkg.in/gomail.v2` and `go.uber.org/zap` are absent and `github.com/nustverse/nustverse/services/pkg` resolves to `../pkg`.
