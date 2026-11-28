# `services/pkg/go.mod`

## Purpose
Go module manifest for the shared NustVerse internal infrastructure library (`services/pkg`) (`MNT1`, `MNT2`, `SEC3`, `SEC4`, `SEC5`, `SEC6`, `SEC8`, `REL1`, `REL3`). Declares the canonical module import path, pins the Go toolchain version to match container builder images, and manages the minimal shared external dependencies required across HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`) and background workers (`worker-file-check`, `worker-notification`) without leaking single-service dependencies or HTTP domain handlers into `pkg`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical module path (`github.com/nustverse/nustverse/services/pkg`)**: Replaces `github.com/nustverse/pkg`, matching every internal import across all 5 Go binaries (`services/identity-catalogue/go.mod.md`, `services/resource/go.mod.md`, `services/moderation-search/go.mod.md`, `services/notification-worker/go.mod.md`) and `replace github.com/nustverse/nustverse/services/pkg => ../pkg`.
  2. **Go toolchain version (`go 1.24`)**: Aligns with `golang:1.24-alpine` in `infra/docker/service.Dockerfile`, `services/resource/Dockerfile.md`, and `services/notification-worker/Dockerfile.md` (superseding the `go 1.25` placeholder in `services/go.work.md`).
  3. **Removes `go.uber.org/zap`**: All NustVerse Go packages and binaries use standard-library `log/slog` structured JSON logging (`services/pkg/middleware/logging.go`, `services/pkg/httputil/response.go`, `services/pkg/telemetry/health.go`).
  4. **Adds missing direct dependencies actually imported by `services/pkg/*`**:
     - `github.com/go-chi/chi/v5` (used by `httputil/response.go` for `chi.URLParam` and `telemetry/health.go` for `chi.Router`)
     - `github.com/redis/go-redis/v9` (used by `middleware/auth.go`, `middleware/ratelimit.go`, and `telemetry/health.go`)
     - `github.com/Azure/azure-sdk-for-go/sdk/azcore` and `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob` (used by `storage/azureblob.go` alongside `minio-go/v7` in `storage/minio.go` per `AGENTS.md` storage-provider abstraction).
  5. **Consolidates deprecated subpackages**: Replaces earlier thin-draft packages (`pkg/auth/jwt.go`, `pkg/db/pool.go`, `pkg/errors/errors.go`, `pkg/minio/client.go`, `pkg/nats/client.go`, `pkg/response/response.go`) with the canonical consolidated packages in `blueprint/CHECKLIST.md`: `pkg/config`, `pkg/db/postgres.go`, `pkg/middleware/{auth,ratelimit,logging}.go`, `pkg/httputil/response.go`, `pkg/storage/{storage,minio,azureblob}.go`, `pkg/events/{nats,outbox}.go`, and `pkg/telemetry/health.go`.
  6. **Strict boundary hygiene**: Keeps service-only dependencies (`github.com/go-chi/cors`, `golang.org/x/sync`, `github.com/dutchcoders/go-clamd`, `github.com/ledongthuc/pdf`) out of `services/pkg/go.mod`.

## Module Definition & Exports
```go
module github.com/nustverse/nustverse/services/pkg

go 1.24

require (
	github.com/Azure/azure-sdk-for-go/sdk/azcore v1.17.0
	github.com/Azure/azure-sdk-for-go/sdk/storage/azblob v1.6.0
	github.com/go-chi/chi/v5 v5.2.1
	github.com/golang-jwt/jwt/v5 v5.2.1
	github.com/google/uuid v1.6.0
	github.com/jackc/pgx/v5 v5.7.2
	github.com/minio/minio-go/v7 v7.0.88
	github.com/nats-io/nats.go v1.39.1
	github.com/redis/go-redis/v9 v9.7.3
)
```
*(Exact patch versions and cryptographic checksums are locked in `services/pkg/go.sum` during `go mod tidy`.)*

## Imports / Direct Dependencies Map
| Package | Direct Consumers Inside `services/pkg` | Purpose |
|---|---|---|
| `github.com/Azure/azure-sdk-for-go/sdk/azcore` | `storage/azureblob.go` | Azure SDK error inspection (`*azcore.ResponseError`) |
| `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob` | `storage/azureblob.go` | Production AKS UAE North Blob Storage & SAS URL signing (`storage.Client`) |
| `github.com/go-chi/chi/v5` | `httputil/response.go`, `telemetry/health.go` | `chi.URLParam` extraction and `/healthz` + `/readyz` route mounting |
| `github.com/golang-jwt/jwt/v5` | `middleware/auth.go` | Supabase JWT (RS256/ES256 JWKS + HS256 local dev) signature & claims validation |
| `github.com/google/uuid` | `db/postgres.go`, `events/{nats,outbox}.go`, `httputil/response.go`, `middleware/logging.go`, `storage/storage.go` | Typed UUID validation, request IDs, `EventID`, and object key construction |
| `github.com/jackc/pgx/v5` | `db/postgres.go`, `events/outbox.go`, `middleware/auth.go` | `pgxpool.Pool`, `WithTx`/`WithReadTx`/`WithActorTx`, `MapPGError`, outbox `SKIP LOCKED`, actor lookup |
| `github.com/minio/minio-go/v7` | `storage/minio.go` | Local Docker Compose / VPS S3-compatible MinIO `storage.Client` implementation |
| `github.com/nats-io/nats.go` | `events/nats.go` | NATS JetStream stream/consumer provisioning (`NUSTVERSE_EVENTS`), `MsgID` dedup publish, pull loop |
| `github.com/redis/go-redis/v9` | `middleware/auth.go`, `middleware/ratelimit.go`, `telemetry/health.go` | Short-TTL actor cache (`auth:actor:*`), distributed IP/actor rate limits, `/readyz` ping check |
| Go stdlib (`log/slog`, `compress/gzip`, `crypto/*`, `net/http`, `encoding/json`) | All `services/pkg/*` subpackages | Structured JSON logging, >1 KB gzip middleware (`PER4`), JWKS ECDSA/RSA key decoding, JSON envelopes |

## Connections to Other Files
- Included in `services/go.work` (`./pkg`) for multi-module local IDE and workspace development.
- Referenced via `replace github.com/nustverse/nustverse/services/pkg => ../pkg` in:
  - `services/identity-catalogue/go.mod` (`identity-catalogue` HTTP service)
  - `services/resource/go.mod` (`resource` HTTP service)
  - `services/moderation-search/go.mod` (`moderation-search` HTTP service)
  - `services/worker-file-check/go.mod` (and `services/file-check-worker/go.mod`)
  - `services/worker-notification/go.mod` (and `services/notification-worker/go.mod`)
- Copied first (`COPY pkg/go.mod pkg/go.sum ./pkg/`) by `infra/docker/service.Dockerfile`, `services/resource/Dockerfile`, and `services/notification-worker/Dockerfile` for deterministic `GOWORK=off` Docker dependency caching.
- Governs compilation of all shared packages:
  - `services/pkg/config/config.go`
  - `services/pkg/db/postgres.go`
  - `services/pkg/middleware/{auth,ratelimit,logging}.go`
  - `services/pkg/httputil/response.go`
  - `services/pkg/storage/{storage,minio,azureblob}.go`
  - `services/pkg/events/{nats,outbox}.go`
  - `services/pkg/telemetry/health.go`

## Endpoints / Logic Owned
- **Shared Library Boundary**:
  - Exposes zero HTTP endpoints or `main()` entrypoints directly (only reusable infrastructure packages and probe handlers mounted by services).
  - Enforces one-way internal package dependency graph inside `pkg` (`config` & `db` -> `httputil` -> `middleware` / `telemetry`; `config` -> `storage` & `events`) so there are zero import cycles.
- **Storage-Provider Independence (`AGENTS.md`)**:
  - Both `minio-go/v7` and `azblob` live behind the `storage.Client` interface in `services/pkg/storage/`, so business modules (`services/resource`, `services/moderation-search`, `services/worker-file-check`) never depend on provider SDKs directly.
- **Standalone Build Support (`GOWORK=off`)**:
  - Must maintain an up-to-date `services/pkg/go.sum` so each downstream service container can run `GOWORK=off go mod download` and `CGO_ENABLED=0 GOOS=linux go build` independently inside `infra/docker/service.Dockerfile`.

## DB Tables & Columns Touched
- None directly (Go module manifest only); governs shared packages that read/write PostgreSQL (`public.event_outbox`, `auth.users`, `public.profiles`, `public.user_roles`, `public.moderator_scopes`) via `github.com/jackc/pgx/v5`.

## Error Handling
- Missing `services/pkg/go.sum`, `go 1.24` toolchain mismatch, or import cycles between `httputil` and `middleware` fail `go vet ./...` / `go test ./...` / `docker build` immediately (`exit 1`).
- CI dependency policy checks verify `go.uber.org/zap`, ClamAV/PDF worker libraries, and domain service packages are absent from `services/pkg/go.mod`.

## Config / Env Vars
- Build/toolchain flags: `GOWORK=off` (Docker/CI), `CGO_ENABLED=0`, `GOOS=linux`, `GOPROXY`.

## Test Notes
- Module & build verification (`MNT2`):
  - `cd services/pkg && GOWORK=off go mod verify` exits `0`.
  - `cd services/pkg && GOWORK=off go vet ./...` and `GOWORK=off go test ./...` pass cleanly without `services/go.work`.
  - `go list -m all` confirms `go.uber.org/zap` is absent and `pgx/v5`, `go-redis/v9`, `nats.go`, `minio-go/v7`, `azblob`, `golang-jwt/jwt/v5`, and `chi/v5` resolve with pinned checksums.
