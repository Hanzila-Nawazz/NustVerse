# `services/identity-catalogue/go.mod`

## Purpose
Go module manifest for the `identity-catalogue` HTTP microservice (`AUTH1-5`, `PROF1-6`, `CAT1-6`, `ADM1-5`, `MOD1`, `MNT1`, `SEC3`, `SEC4`, `SEC8`). Declares the canonical module import path, pins the Go toolchain version to match container builds, declares direct external dependencies (including `go-redis/v9` for actor cache invalidation and rate limiting), and wires the local `replace` directive to `services/pkg` so standalone `GOWORK=off` Docker builds resolve shared packages deterministically without relying on `go.work`.

**Architectural & Contradiction Reconciliation**:
- Fixes five contradictions from the earlier thin stub:
  1. **Canonical module path**: Uses `module github.com/nustverse/nustverse/services/identity-catalogue` (replacing `github.com/nustverse/identity-catalogue`), matching all imports in `services/identity-catalogue/cmd/server/main.go` and `services/identity-catalogue/internal/{handler,service,repository,router}/*.go`.
  2. **Go toolchain version (`go 1.24`)**: Aligns with `golang:1.24-alpine` in `infra/docker/service.Dockerfile` and `services/moderation-search/go.mod.md` (superseding `go 1.25` in `services/go.work` and `services/identity-catalogue/Dockerfile`).
  3. **Removes `go.uber.org/zap`**: All NustVerse Go services use standard-library `log/slog` JSON logging via `services/pkg/middleware/logging.go`.
  4. **Adds `github.com/redis/go-redis/v9` & `services/pkg` `replace`**: `services/identity-catalogue/cmd/server/main.go`, `internal/service/profile_service.go`, and `internal/service/admin_service.go` directly import `github.com/redis/go-redis/v9` for IP rate limiting and `auth:actor:{userID}` cache invalidation, and `infra/docker/service.Dockerfile` builds with `GOWORK=off` requiring `require github.com/nustverse/nustverse/services/pkg v0.0.0` + `replace github.com/nustverse/nustverse/services/pkg => ../pkg`.
  5. **Canonical entrypoint & port**: Entrypoint is `./cmd/server` (`services/identity-catalogue/cmd/server/main.go`), listening on `PORT` (with legacy `IC_PORT` fallback, default `8081`).

## Exports / Module Definition
```go
module github.com/nustverse/nustverse/services/identity-catalogue

go 1.24

require (
	github.com/go-chi/chi/v5 v5.2.1
	github.com/google/uuid v1.6.0
	github.com/jackc/pgx/v5 v5.7.2
	github.com/nustverse/nustverse/services/pkg v0.0.0
	github.com/redis/go-redis/v9 v9.7.3
)

replace github.com/nustverse/nustverse/services/pkg => ../pkg
```
*(Exact patch versions and checksums are locked in `services/identity-catalogue/go.sum` during `go mod tidy`.)*

## Imports / Direct & Transitive Dependencies
| Package | Direct / Indirect | Purpose in `identity-catalogue` |
|---|---|---|
| `github.com/nustverse/nustverse/services/pkg` | Direct (`replace ../pkg`) | Shared `config`, `db` (`Pool`, `AppError`), `httputil`, `middleware` (`auth`, `logging`, `ratelimit`), and `telemetry` (`Checker`) |
| `github.com/go-chi/chi/v5` | Direct | Chi HTTP router (`internal/router/router.go`) and URL path parameter extraction (`chi.URLParam` in `internal/handler/admin.go`) |
| `github.com/google/uuid` | Direct | Strongly typed UUIDs across profile, support, catalogue, and admin DTOs/handlers/repos |
| `github.com/jackc/pgx/v5` | Direct | `pgx.Tx` transactions and `pgx.ErrNoRows` checks in `internal/repository/{profile,catalogue,admin}_repo.go` |
| `github.com/redis/go-redis/v9` | Direct | `*redis.Client` initialization in `cmd/server/main.go` and `auth:actor:{userID}` cache invalidation in `profile_service.go` & `admin_service.go` |
| `github.com/golang-jwt/jwt/v5` | Indirect (via `services/pkg`) | Supabase JWT RS256/ES256 JWKS and HS256 verification in `middleware/auth.go` |
| Go stdlib (`log/slog`, `net/http`, `context`, `encoding/json`, `time`) | Standard library | HTTP server, structured JSON logging, strict JSON request decoding |

## Connections to Other Files
- Included in `services/go.work` (`./identity-catalogue`) alongside `./pkg` for local multi-module IDE/test workspace builds.
- Depends on `services/pkg/go.mod` via `replace github.com/nustverse/nustverse/services/pkg => ../pkg`.
- Copied and resolved first (`COPY pkg/go.mod ...` and `COPY identity-catalogue/go.mod ...`, `RUN GOWORK=off go mod download`) in `infra/docker/service.Dockerfile` (`SERVICE=identity-catalogue`, `HEALTH_PORT=8081`) and `services/identity-catalogue/Dockerfile`.
- Governs compilation of `services/identity-catalogue/cmd/server/main.go` and all packages under `services/identity-catalogue/internal/{handler,service,repository,router,config,model}/`.

## Endpoints / Logic Owned
- **Module Boundary & Dependency Hygiene**:
  - Isolates identity, profile, support request, academic catalogue, auth hook, and admin domain logic from `resource`, `moderation-search`, and background workers.
  - Explicitly excludes NATS (`github.com/nats-io/nats.go`), object storage SDKs (`minio-go/v7`, `azblob`), ClamAV, PDF/OOXML extractors, and SMTP libraries (`identity-catalogue` does not touch `resources`/`file_check_jobs` outbox events or blob storage per `cmd/server/main.go.md`).
- **Standalone Container Build Contract**:
  - `replace github.com/nustverse/nustverse/services/pkg => ../pkg` enables deterministic `CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath -o /out/identity-catalogue ./cmd/server` when `services/` is supplied as the Docker build context.
- **Listening Port**:
  - Binds `PORT` (with legacy `IC_PORT` fallback, default `8081` in `infra/docker-compose.yml` and `infra/docker/service.Dockerfile`).

## DB Tables & Columns Touched
- None directly (Go module manifest only); governs the binary that accesses `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.allowed_email_domains`, `public.resource_types`, `public.tags`, `public.profiles`, `public.profile_directory`, `public.roles`, `public.user_roles`, `public.moderator_scopes`, `public.support_requests`, `public.catalogue_requests`, `public.audit_log`, `public.search_no_results`, `auth.users`, and `app_private.*`.

## Error Handling
- Missing `go.sum` entries, `go` toolchain mismatch (`< 1.24`), or invoking `docker build` with the wrong context (`services/identity-catalogue/` instead of `services/`, breaking `../pkg`) fails `go mod download` / `go build` immediately (`exit 1`).
- CI dependency checks verify `go.uber.org/zap` and unused worker/storage SDKs are absent from `go.mod`.

## Config / Env Vars
- Build/toolchain flags: `GOWORK=off` (Docker/CI), `CGO_ENABLED=0`, `GOOS=linux`, `GOPROXY`.
- Runtime port associated with this module: `PORT` (fallback `IC_PORT`, default `8081`), `HEALTH_PORT=8081`.

## Test Notes
- Module & build verification (`MNT2`):
  - `cd services/identity-catalogue && GOWORK=off go mod verify` exits `0`.
  - `cd services/identity-catalogue && GOWORK=off go vet ./...` and `GOWORK=off go test ./...` succeed without `services/go.work`.
  - `go list -m all` confirms `github.com/redis/go-redis/v9` is resolved, `go.uber.org/zap` is absent, and `github.com/nustverse/nustverse/services/pkg` resolves to `../pkg`.
