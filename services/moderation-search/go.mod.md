# `services/moderation-search/go.mod`

## Purpose
Go module manifest for the `moderation-search` HTTP microservice (`MOD1-7`, `SRCH1-9`, `NOTF1-6`, `ADM3`, `ADM5`, `MNT1`). Declares the canonical module import path, pins the Go toolchain version to match container builds, declares direct external dependencies, and wires the local `replace` directive to `services/pkg` so standalone `GOWORK=off` Docker builds resolve shared packages deterministically without depending on `go.work`.

**Architectural & Contradiction Reconciliation**:
- Fixes four inconsistencies from the earlier thin draft:
  1. **Canonical module path**: Uses `module github.com/nustverse/nustverse/services/moderation-search` (replacing `github.com/nustverse/moderation-search`), matching all internal package imports in `services/moderation-search/cmd/server/main.go` and `services/moderation-search/internal/{handler,service,repository,router}/*.go`.
  2. **Go toolchain version (`go 1.24`)**: Aligns with `golang:1.24-alpine` in `services/moderation-search/Dockerfile` and `infra/docker/service.Dockerfile` (superseding the `go 1.25` placeholder in `services/go.work`).
  3. **Removes `go.uber.org/zap`**: All NustVerse Go services and `services/pkg/middleware/logging.go` use standard-library `log/slog` JSON logging.
  4. **Adds `services/pkg` `replace` and full direct dependencies**: `services/moderation-search/Dockerfile` builds with `GOWORK=off`, which requires `require github.com/nustverse/nustverse/services/pkg v0.0.0` plus `replace github.com/nustverse/nustverse/services/pkg => ../pkg`, along with direct imports `google/uuid`, `jackc/pgx/v5`, `redis/go-redis/v9`, and `golang.org/x/sync`.

## Module Definition & Exports
```go
module github.com/nustverse/nustverse/services/moderation-search

go 1.24

require (
	github.com/go-chi/chi/v5 v5.2.1
	github.com/google/uuid v1.6.0
	github.com/jackc/pgx/v5 v5.7.2
	github.com/nustverse/nustverse/services/pkg v0.0.0
	github.com/redis/go-redis/v9 v9.7.3
	golang.org/x/sync v0.12.0
)

replace github.com/nustverse/nustverse/services/pkg => ../pkg
```
*(Exact patch versions are locked in `services/moderation-search/go.sum` during `go mod tidy`.)*

## Imports / Direct & Transitive Dependencies
| Package | Direct / Indirect | Purpose in `moderation-search` |
|---|---|---|
| `github.com/nustverse/nustverse/services/pkg` | Direct (`replace ../pkg`) | Shared `config`, `db` (`Pool`, `AppError`), `events` (`Client`, `OutboxRelay`), `httputil`, `middleware` (`auth`, `logging`, `ratelimit`), `storage` (`Client`), and `telemetry` (`Checker`) |
| `github.com/go-chi/chi/v5` | Direct | Chi router (`internal/router/router.go`) and health handler mount (`internal/handler/health.go`) |
| `github.com/google/uuid` | Direct | Strongly typed UUIDs across moderation, search, notification, and audit DTOs/handlers/repos |
| `github.com/jackc/pgx/v5` | Direct | Transaction types (`pgx.Tx`) and `pgx.ErrNoRows` checks in `internal/repository/*.go` |
| `github.com/redis/go-redis/v9` | Direct | `*redis.Client` wiring in `cmd/server/main.go` and `/readyz` ping check in `internal/handler/health.go` |
| `golang.org/x/sync` | Direct | `errgroup.WithContext` lifecycle coordination (`http.Server` + `events.OutboxRelay`) in `cmd/server/main.go` |
| `github.com/nats-io/nats.go`, `github.com/minio/minio-go/v7`, `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`, `github.com/golang-jwt/jwt/v5` | Indirect (via `services/pkg`) | JetStream `OutboxRelay`, `ADM3` permanent deletion cleanup on MinIO/Azure Blob, and Supabase JWT verification |

## Connections to Other Files
- Included in `services/go.work` (`./moderation-search`) alongside `./pkg` for unified local IDE/testing workspace builds.
- Depends on `services/pkg/go.mod` via the local `replace ../pkg` mapping.
- Copied and resolved first (`COPY pkg/go.mod ...` and `COPY moderation-search/go.mod ...`, `RUN GOWORK=off go mod download`) in `services/moderation-search/Dockerfile` and `infra/docker/service.Dockerfile` (`SERVICE=moderation-search`) for deterministic Docker layer caching.
- Governs compilation of `services/moderation-search/cmd/server/main.go` and all packages under `services/moderation-search/internal/{handler,service,repository,router,model}/`.

## Endpoints / Logic Owned
- **Module Boundary & Dependency Hygiene**:
  - Isolates `moderation-search` HTTP/domain code from `identity-catalogue`, `resource`, and background workers while sharing infrastructure adapters through `services/pkg`.
  - Ensures `moderation-search` does **not** import file-scanning/extraction libraries (`pdf`, OOXML, ClamAV) or SMTP libraries (`worker-file-check` / `worker-notification` only).
- **Standalone Container Build Contract**:
  - `replace github.com/nustverse/nustverse/services/pkg => ../pkg` enables `CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath -o /out/moderation-search ./cmd/server` when `services/` is passed as the Docker build context.
- **Listening Port**:
  - HTTP server binds `PORT` (default `8083` in `infra/docker-compose.yml` and `services/moderation-search/Dockerfile`; matches legacy `MS_PORT=8083` in `infra/.env.example` when mapped into `PORT`).

## Data / DB Tables & Functions Touched
- None (Go module manifest only).

## Error Handling
- Missing `go.sum` entries, mismatched `go 1.24` toolchain version, or missing `../pkg` directory during container build fails `go mod download` / `go build` immediately (`exit 1`), preventing broken artifacts from entering the runtime image.
- Relative `replace => ../pkg` fails cleanly if someone attempts to run `docker build` with `services/moderation-search/` as the build context instead of `services/` (enforced by `services/moderation-search/Dockerfile` and `infra/docker/service.Dockerfile`).

## Config / Env
- Build/toolchain flags: `GOWORK=off` (in Docker/CI isolated builds), `CGO_ENABLED=0`, `GOOS=linux`, `GOPROXY`.
- Runtime port associated with this service module: `PORT=8083` (or `MS_PORT=8083` mapped in Compose), `HEALTH_PORT=8083`.

## Test Notes
- Module & build verification (`MNT2`):
  - `cd services/moderation-search && GOWORK=off go mod verify` exits `0`.
  - `cd services/moderation-search && GOWORK=off go vet ./...` and `GOWORK=off go test ./...` succeed without relying on `services/go.work`.
  - Verify `go.uber.org/zap` does not appear in `go.mod` or `go list -m all` (`log/slog` only).
