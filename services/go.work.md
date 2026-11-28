# `services/go.work`

## Purpose
Go workspace manifest linking NustVerse's shared internal infrastructure module (`services/pkg`) with all five Go service and worker modules (`identity-catalogue`, `resource`, `moderation-search`, and the two background workers) for unified local IDE resolution, cross-module refactoring, and `go test` runs without publishing internal modules to an external registry (`MNT1`, `MNT2`).

**Architectural & Contradiction Reconciliation**:
- **Fixes 3 contradictions from the earlier thin draft**:
  1. **Go toolchain version (`go 1.24`, NOT `go 1.25`)**: Aligns with `go 1.24` declared in `services/pkg/go.mod.md`, `services/identity-catalogue/go.mod.md`, `services/resource/go.mod.md`, `services/moderation-search/go.mod.md`, `services/notification-worker/go.mod.md`, and `golang:1.24-alpine` in `infra/docker/service.Dockerfile.md` (`services/pkg/go.mod.md` explicitly flagged `go 1.25` in `services/go.work.md` as an outdated placeholder).
  2. **Worker directory consolidation (`worker-file-check` & `worker-notification` vs `file-check-worker` & `notification-worker`)**: Canonical paths in `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile`, and `infra/k8s/keda-and-hpa.yml` are **`./worker-file-check`** and **`./worker-notification`**, while earlier thin-draft paths in `infra/docker-compose.yml.md` used `./file-check-worker` and `./notification-worker`. Because Go requires every path in `go.work`'s `use (...)` block to exist on disk with a `go.mod`, `services/go.work` **must** reference the exact on-disk worker directories (`./worker-file-check` and `./worker-notification` once consolidated, or `./file-check-worker` and `./notification-worker` prior to renaming — never non-existent directories or duplicate modules).
  3. **Clarifies `go.work.sum` & `GOWORK=off` container builds**: `go.work.sum` contains only cryptographic checksums (never runtime secrets per `SEC8`), though teams often keep `go.work.sum` gitignored or synced locally via `go work sync`. Production/CI Docker builds (`infra/docker/service.Dockerfile`) intentionally build with **`GOWORK=off`** using each service's `replace github.com/nustverse/nustverse/services/pkg => ../pkg` directive so building one microservice never downloads dependencies belonging only to other services (e.g., ClamAV/PDF dependencies stay out of HTTP API pods).

## Exports / Workspace Definition
Canonical consolidated workspace layout (`services/go.work`):
```go
go 1.24

use (
	./pkg
	./identity-catalogue
	./resource
	./moderation-search
	./worker-file-check
	./worker-notification
)
```
*(Pre-consolidation legacy layout if worker directories are still named `file-check-worker` / `notification-worker`: substitute `./file-check-worker` and `./notification-worker` in the `use` block until directory consolidation completes.)*

## Imports / Member Modules
| Directory | Go Module Path (`go.mod`) | Binary Entrypoint | Default Port | Role |
|---|---|---|---|---|
| `./pkg` | `github.com/nustverse/nustverse/services/pkg` | Library only | — | Config, `pgxpool` DB, JWT/RBAC/rate-limit/logging middleware, `httputil`, MinIO/Azure Blob `storage.Client`, NATS `OutboxRelay`, `/healthz` + `/readyz` |
| `./identity-catalogue` | `github.com/nustverse/nustverse/services/identity-catalogue` | `./cmd/server` | `8081` | Auth hook, profiles, support requests, academic catalogue, catalogue requests, admin API |
| `./resource` | `github.com/nustverse/nustverse/services/resource` | `./cmd/server` | `8082` | Drafts, revisions, presigned quarantine upload/clean download URLs, submissions, bookmarks/votes/reports, outbox relay |
| `./moderation-search` | `github.com/nustverse/nustverse/services/moderation-search` | `./cmd/server` | `8083` | Weighted FTS + trigram search, suggestions, moderation queue/review, notifications, course follows, outbox relay |
| `./worker-file-check` *(legacy `./file-check-worker`)* | `github.com/nustverse/nustverse/services/worker-file-check` | `./cmd/worker` *(legacy `./cmd`)* | `8080` (`HEALTH_ADDR`) | NATS pull consumer + DB sweeper: magic bytes, SHA-256, ClamAV `zINSTREAM`, 50-page PDF/DOCX/PPTX extraction, quarantine -> clean promotion, outbox relay |
| `./worker-notification` *(legacy `./notification-worker`)* | `github.com/nustverse/nustverse/services/worker-notification` | `./cmd/worker` *(legacy `./cmd`)* | `8080` (`HEALTH_ADDR`) | NATS pull consumer + `DigestScheduler`: inbox fan-out, email opt-out, SMTP delivery/retries, daily `09:00 Asia/Karachi` moderator digest |

## Connections to Other Files
- Links all module manifests:
  - `services/pkg/go.mod`
  - `services/identity-catalogue/go.mod`
  - `services/resource/go.mod`
  - `services/moderation-search/go.mod`
  - `services/file-check-worker/go.mod` (and canonical `services/worker-file-check/go.mod`)
  - `services/notification-worker/go.mod` (and canonical `services/worker-notification/go.mod`)
- Bypassed intentionally via `GOWORK=off` in per-service container builds (`infra/docker/service.Dockerfile`, `services/identity-catalogue/Dockerfile`, `services/resource/Dockerfile`, `services/moderation-search/Dockerfile`, `services/file-check-worker/Dockerfile`, `services/notification-worker/Dockerfile`), which instead rely on `replace github.com/nustverse/nustverse/services/pkg => ../pkg` inside each service `go.mod`.

## Endpoints / Logic Owned
- **Multi-Module Local Development Resolution**:
  - Allows running `go test ./...`, `go vet ./...`, and `gopls` language-server checks from `services/` across `pkg` and all 5 services simultaneously, with edits in `services/pkg` taking effect immediately without version bumping.
- **Strict Dependency & Container Isolation (`GOWORK=off`)**:
  - `services/go.work` must **not** be treated as the sole dependency resolution mechanism for containers: each service `go.mod` MUST keep its own `require github.com/nustverse/nustverse/services/pkg v0.0.0` + `replace github.com/nustverse/nustverse/services/pkg => ../pkg` and its own `go.sum` so CI/Docker builds isolate per-service dependencies cleanly.
- **One-Way Dependency Graph**:
  - Downstream service/worker modules may import `services/pkg`, while `services/pkg` MUST NEVER import any service or worker module, and services MUST NEVER import each other's `internal/` packages.

## DB Tables & Columns Touched
- None directly (Go workspace manifest only).

## Error Handling
- Listing a non-existent directory or a directory missing `go.mod` in `use (...)` causes all `go` commands inside `services/` to fail immediately (`go: directory ... does not contain a module`).
- Declaring a `go` directive newer than the installed SDK or Docker builder image (`golang:1.24-alpine`) fails builds or triggers toolchain auto-switching; keep `go 1.24` aligned with every `go.mod` and `Dockerfile`.
- Out-of-sync `go.sum` files across modules surface immediately when verified with `GOWORK=off`.

## Config / Env Vars
- `GOWORK` — defaults to locating `services/go.work` locally; set `GOWORK=off` in CI per-module verification and inside `infra/docker/service.Dockerfile`.
- `GOTOOLCHAIN` — recommended `local` in CI/Docker to enforce pinned `go 1.24` toolchain determinism.
- `GOPROXY` — Go module proxy configuration for non-workspace dependencies.

## Test Notes
- Workspace & standalone verification (`MNT2`):
  - From `services/`: `go work sync` completes cleanly with exit `0`, and `go vet ./pkg/... ./identity-catalogue/... ./resource/... ./moderation-search/... ./worker-file-check/... ./worker-notification/...` succeeds.
  - Per-module isolated CI check (proving container build compatibility without `go.work`): run `GOWORK=off go mod verify && GOWORK=off go vet ./... && GOWORK=off go test ./...` inside `services/pkg` and each of the 5 service/worker directories.
