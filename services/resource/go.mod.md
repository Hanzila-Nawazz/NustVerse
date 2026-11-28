# `services/resource/go.mod`

## Purpose
Go module manifest for the `resource` HTTP microservice (`UPL1-8`, `RES1-7`, `MOD5`, `CHK7`, `REL3`, `SEC5`, `MNT1`). Declares the canonical module import path, pins the Go toolchain version to match container builds, declares direct external dependencies, and wires the local `replace` directive to `services/pkg` so standalone `GOWORK=off` Docker builds resolve shared infrastructure packages deterministically without relying on `go.work`.


## Module Definition & Exports
```go
module github.com/nustverse/nustverse/services/resource

go 1.24

require (
	github.com/go-chi/chi/v5 v5.2.1
	github.com/go-chi/cors v1.2.1
	github.com/google/uuid v1.6.0
	github.com/jackc/pgx/v5 v5.7.2
	github.com/nustverse/nustverse/services/pkg v0.0.0
	github.com/redis/go-redis/v9 v9.7.3
	golang.org/x/sync v0.12.0
)

replace github.com/nustverse/nustverse/services/pkg => ../pkg
```
Checksums will be committed in go.sum during implementation.

## Imports / Direct & Transitive Dependencies
| Package | Direct / Indirect | Purpose in `resource` |
|---|---|---|
| `github.com/nustverse/nustverse/services/pkg` | Direct (`replace ../pkg`) | Shared `config`, `db` (`Pool`, `AppError`, `MapPGError`), `events` (`Client`, `OutboxRelay`), `httputil`, `middleware` (`auth`, `logging`, `ratelimit`), `storage` (`Client`, `PresignedPut`, `PresignedGet`), and `telemetry` (`Checker`) |
| `github.com/go-chi/chi/v5` | Direct | Chi HTTP router (`internal/router/router.go`) and health handler mount (`internal/handler/health.go`) |
| `github.com/google/uuid` | Direct | Strongly typed UUIDs across drafts, revisions, files, upload sessions, downloads, bookmarks, votes, reports, and idempotency keys |
| `github.com/jackc/pgx/v5` | Direct | `pgx.Tx` transaction closures (`WithTx`, `WithReadTx`) and `pgx.ErrNoRows` checks in `internal/repository/{resource,interaction}_repo.go` |
| `github.com/redis/go-redis/v9` | Direct | `*redis.Client` wiring in `cmd/server/main.go`, `/readyz` `RedisPingCheck` in `internal/handler/health.go`, and rate-limit / auth cache backing |
| `golang.org/x/sync` | Direct | `errgroup.WithContext` coordinating `http.Server` and `events.OutboxRelay` in `cmd/server/main.go` |
| `github.com/minio/minio-go/v7`, `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`, `github.com/nats-io/nats.go`, `github.com/golang-jwt/jwt/v5` | Indirect (via `services/pkg`) | MinIO S3 vs Azure Blob SAS presigning (`PresignUpload`/`PresignDownload`/`StatObject`/`DeleteObject`), NATS JetStream `OutboxRelay`, and Supabase JWT verification |

## Connections to Other Files
- Included in `services/go.work` (`./resource`) alongside `./pkg` for local workspace builds and cross-module refactoring.
- Depends on `services/pkg/go.mod` via `replace github.com/nustverse/nustverse/services/pkg => ../pkg`.
- Copied and resolved first (`COPY pkg/go.{mod,sum}` and `COPY resource/go.{mod,sum}`, `RUN GOWORK=off go mod download`) in `services/resource/Dockerfile` and `infra/docker/service.Dockerfile` (`SERVICE=resource`, `HEALTH_PORT=8082`) for deterministic Docker layer caching.
- Governs compilation of `services/resource/cmd/server/main.go` and all packages under `services/resource/internal/{handler,service,repository,router}/`.
- Served behind Kong (`infra/kong/kong.yml` -> `http://resource:8082`) and scaled in AKS by `infra/k8s/keda-and-hpa.yml` (`minReplicas: 2`, `maxReplicas: 6`).

## Endpoints / Logic Owned
- **Module Boundary & Dependency Hygiene**:
  - Keeps `resource` isolated from `identity-catalogue` (catalogue/admin CRUD), `moderation-search` (FTS/moderation), ClamAV/PDF/OOXML scanning (`file-check-worker`), and SMTP email libraries (`notification-worker`).
  - Enforces storage-provider independence (`AGENTS.md`): switching between MinIO (`STORAGE_PROVIDER=minio`) and Azure Blob (`STORAGE_PROVIDER=azure_blob`) requires zero changes to `services/resource/go.mod` or `services/resource/internal/*`.
- **Standalone Container Build Contract**:
  - `replace github.com/nustverse/nustverse/services/pkg => ../pkg` enables deterministic `CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath -o /out/resource ./cmd/server` when `services/` is supplied as the Docker build context.
- **Listening Port**:
  - HTTP server binds `PORT` (default `8082` in `infra/docker-compose.yml` and `services/resource/Dockerfile`; aligns with `HEALTH_PORT=8082` and legacy `RS_PORT=8082` in `infra/.env.example`).

## DB Tables & Columns Touched
- None directly (Go module manifest only); governs the service binary that reads/writes `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.upload_sessions`, `public.upload_daily_usage`, `public.resource_submissions`, `public.file_check_jobs`, `public.bookmarks`, `public.helpful_votes`, `public.resource_reports`, `public.resource_downloads`, `public.event_outbox`, and executes `app_private.submit_resource` and `app_private.edit_contribution`.

## Error Handling
- Missing `go.sum` entries, `go 1.24` toolchain mismatches, or building with `services/resource/` instead of `services/` as the Docker context fails `go mod download` / `go build` immediately (`exit 1`).
- CI dependency lint prevents direct imports of `go.uber.org/zap`, `minio-go/v7`, or `azblob` inside `services/resource/internal/` outside `services/pkg/storage`.

## Config / Env Vars
- Build/toolchain flags: `GOWORK=off` (Docker/CI), `CGO_ENABLED=0`, `GOOS=linux`, `GOPROXY`.
- Runtime port associated with this service module: `PORT=8082` (legacy `RS_PORT=8082`), `HEALTH_PORT=8082`.

## Test Notes
- Module & build verification (`MNT2`):
  - `cd services/resource && GOWORK=off go mod verify` exits `0`.
  - `cd services/resource && GOWORK=off go vet ./...` and `GOWORK=off go test ./...` succeed without `services/go.work`.
  - `go list -m all` confirms `go.uber.org/zap` is absent and `github.com/nustverse/nustverse/services/pkg` resolves to `../pkg`.
