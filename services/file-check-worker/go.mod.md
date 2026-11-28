# `services/file-check-worker/go.mod`

## Purpose
Go module manifest for the asynchronous file-check background worker (`CHK1-7`, `UPL2`, `UPL6`, `REL1`, `REL3`, `MNT1`, `MNT2`, `SEC8`). Declares the canonical module import path, pins the Go toolchain version to match Alpine container builder images, declares direct external dependencies for PostgreSQL, PDF text extraction, and goroutine orchestration, and wires the relative `replace` directive to `services/pkg` so isolated `GOWORK=off` Docker builds compile reproducibly without requiring `services/go.work`.

**Architectural & Contradiction Reconciliation**:
- **Directory consolidation (`services/file-check-worker` vs `services/worker-file-check`)**: Per `blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile.md`, `infra/k8s/keda-and-hpa.yml.md`, and `services/worker-file-check/cmd/worker/main.go.md`, the canonical consolidated directory path is `services/worker-file-check/` (`./cmd/worker`), while `services/file-check-worker/` is the earlier draft path referenced in `services/go.work` and `infra/docker-compose.yml`. Keep `module github.com/nustverse/nustverse/services/file-check-worker` aligned here (or `github.com/nustverse/nustverse/services/worker-file-check` once consolidated under `services/worker-file-check/go.mod`), preserving `go 1.24` and the `../pkg` `replace` directive.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical module path & `services/pkg` `replace`**: Replaces `module github.com/nustverse/file-check-worker` with `module github.com/nustverse/nustverse/services/file-check-worker` (canonical target `github.com/nustverse/nustverse/services/worker-file-check`) and adds `require github.com/nustverse/nustverse/services/pkg v0.0.0` + `replace github.com/nustverse/nustverse/services/pkg => ../pkg` so `GOWORK=off` builds in `infra/docker/service.Dockerfile` and `services/file-check-worker/Dockerfile` resolve `services/pkg` cleanly.
  2. **Go toolchain version (`go 1.24`)**: Aligns with `golang:1.24-alpine` across `infra/docker/service.Dockerfile.md` and all sibling `go.mod.md` files (superseding the `go 1.25` placeholder in `services/go.work`).
  3. **Storage & NATS are indirect via `services/pkg` (`AGENTS.md`, `storage.go.md`, `nats.go.md`)**: Removes direct coupling to `github.com/minio/minio-go/v7` and `github.com/nats-io/nats.go`. The worker imports `services/pkg/storage` (`storage.Client` supporting both MinIO and Azure Blob Storage) and `services/pkg/events` (`events.Client`, `events.OutboxRelay`), keeping relational/worker logic completely decoupled from storage vendors.
  4. **Removes `github.com/dutchcoders/go-clamd`**: `clamav.go` (`services/file-check-worker/internal/worker/clamav.go` / `services/worker-file-check/internal/scanner/clamav.go`) speaks the `clamd` `zPING\0` and `zINSTREAM\0` TCP wire protocol directly over stdlib `net.Conn` with zero third-party ClamAV library dependency.
  5. **Replaces `pdfcpu` & `unidoc/unioffice` (`libreoffice`) with pure-Go `github.com/ledongthuc/pdf` + stdlib OOXML**: Per `services/worker-file-check/internal/extractor/text.go.md` and `infra/docker/service.Dockerfile.md`, PDF extraction uses pure-Go `github.com/ledongthuc/pdf` (first 50 pages, no OCR) and DOCX/PPTX extraction uses Go stdlib `archive/zip` + `encoding/xml` (`word/document.xml`, `ppt/slides/slide*.xml`). Eliminating `unioffice` and `libreoffice` removes commercial license conflicts, CGO, and Debian image bloat so the worker builds as a static `CGO_ENABLED=0` binary on `alpine:3.21`.
  6. **Internal HTTP health probes & KEDA scaling (`cmd/main.go.md`, `keda-and-hpa.yml.md`)**: The worker exposes `/healthz` + `/readyz` on `HEALTH_ADDR=:8080` via `services/pkg/telemetry` (`telemetry.ServeHealth`), and KEDA `worker-file-check-scaler` scales **`minReplicaCount: 1` to `maxReplicaCount: 6`** (not `0` at idle, so the DB stale-lease sweeper + `OutboxRelay` always stay active) based on pending messages in stream **`NUSTVERSE_EVENTS`**, durable consumer **`worker-file-check`** (not `UPLOAD_EVENTS`).

## Module Definition & Exports
```go
module github.com/nustverse/nustverse/services/file-check-worker

go 1.24

require (
	github.com/google/uuid v1.6.0
	github.com/jackc/pgx/v5 v5.7.2
	github.com/ledongthuc/pdf v0.0.0-20240201131950-da5b75280b06
	github.com/nustverse/nustverse/services/pkg v0.0.0
	golang.org/x/sync v0.12.0
)

replace github.com/nustverse/nustverse/services/pkg => ../pkg
```
*(Exact patch versions and checksums are locked in `go.sum` during `go mod tidy`. When consolidated into `services/worker-file-check/go.mod`, update the module line to `module github.com/nustverse/nustverse/services/worker-file-check`.)*

## Imports / Direct & Transitive Dependencies
| Package | Direct / Indirect | Purpose in File-Check Worker |
|---|---|---|
| `github.com/nustverse/nustverse/services/pkg` | Direct (`replace ../pkg`) | Shared `config`, `db` (`Pool`, `IsUniqueViolation`), `events` (`Client`, `EnsureStream`, `EnsurePullConsumer`, `ConsumeLoop`, `OutboxRelay`), `middleware` (`NewLogger`), `storage` (`Client`, `OpenObject`, `PromoteToClean`, `DeleteObject`), and `telemetry` (`Checker`, `ServeHealth`) |
| `github.com/google/uuid` | Direct | Strongly typed UUIDs for `JobID`, `ResourceID`, `RevisionID`, `FileID`, `CourseID`, `UploaderID`, and `DuplicateOfFileID` |
| `github.com/jackc/pgx/v5` | Direct | `pgx.Tx` closures and `pgx.ErrNoRows` checks in `CheckRepo` / `JobRepo` |
| `github.com/ledongthuc/pdf` | Direct | Pure-Go PDF text extraction up to 50 pages without OCR (`CHK5`) |
| `golang.org/x/sync` | Direct | `errgroup.WithContext` coordinating `/healthz` + `/readyz` probe server, `JobRunner` pull workers + DB sweeper, and `OutboxRelay` |
| `github.com/nats-io/nats.go` (and `jetstream`) | Indirect (via `services/pkg`) | JetStream pull consumption on stream `NUSTVERSE_EVENTS`, durable consumer `"worker-file-check"` (`nustverse.resource.check_requested`) |
| `github.com/minio/minio-go/v7`, `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob` | Indirect (via `services/pkg`) | Provider-agnostic quarantine download, clean promotion, and infected/duplicate blob deletion (`STORAGE_PROVIDER=minio` or `azure_blob`) |
| Go stdlib (`archive/zip`, `encoding/xml`, `crypto/sha256`, `net`, `encoding/binary`, `log/slog`) | Standard library | Deterministic magic-byte/OOXML/zip-bomb inspection (`CHK1`), streaming SHA-256 hashing (`CHK3`), `clamd` TCP `zINSTREAM\0` scanning (`CHK2`), DOCX/PPTX XML extraction (`CHK5`), and JSON logging |

## Connections to Other Files
- Included in `services/go.work` alongside `./pkg` for local multi-module IDE and `go test` workspace runs.
- Depends on `services/pkg/go.mod` via `replace github.com/nustverse/nustverse/services/pkg => ../pkg`.
- Copied and resolved first (`COPY pkg/go.{mod,sum}` and `COPY worker-file-check/go.{mod,sum}` -> `RUN GOWORK=off go mod download`) in `services/file-check-worker/Dockerfile` and `infra/docker/service.Dockerfile` (`SERVICE=worker-file-check`, `HEALTH_PORT=8080`).
- Governs compilation of `services/file-check-worker/cmd/main.go` (`services/worker-file-check/cmd/worker/main.go`) and internal packages under `internal/config/`, `internal/repository/` (`job.go` / `check_repo.go`), `internal/worker/` (`consumer.go`, `checker.go`, `clamav.go`, `extractor.go`), and canonical `services/worker-file-check/internal/{consumer,scanner,extractor,repository}/`.
- Scaled in AKS by `infra/k8s/keda-and-hpa.yml` (`worker-file-check-scaler`).

## Endpoints / Logic Owned
- **Module Boundary & Dependency Hygiene**:
  - Isolates asynchronous file verification (signature/zip-bomb checks, ClamAV TCP scanning, SHA-256 deduplication, 50-page text extraction, quarantine-to-clean promotion, and check-transition outbox relay) from HTTP API microservices (`identity-catalogue`, `resource`, `moderation-search`) and SMTP delivery (`worker-notification`).
  - Explicitly excludes HTTP router frameworks (`go-chi/chi/v5` directly — health HTTP uses `telemetry.ServeHealth`), Redis (`go-redis/v9`), JWT validation (`golang-jwt/jwt/v5`), `go.uber.org/zap`, `go-clamd`, `pdfcpu`, and `unioffice`.
- **Standalone Container Build Contract**:
  - `replace github.com/nustverse/nustverse/services/pkg => ../pkg` enables deterministic `CGO_ENABLED=0 GOOS=linux GOWORK=off go build -trimpath -o /out/nustverse-service ./cmd/worker` (or `./cmd`) when `services/` is supplied as the Docker build context.
- **Internal Probe Port**:
  - Exposes no public Kong-routed API; binds `HEALTH_ADDR` (default `:8080`, `HEALTH_PORT=8080`) strictly for Docker `HEALTHCHECK` and Kubernetes `/healthz` + `/readyz` probes.

## DB Tables & Columns Touched
- None directly (Go module manifest only); governs the worker binary that reads/writes `public.file_check_jobs`, `public.resources`, `public.resource_revisions`, `public.resource_files`, `public.file_hash_claims`, `public.resource_duplicate_flags`, `public.course_offerings`, `public.audit_log`, and `public.event_outbox`.

## Error Handling
- Missing `go.sum` entries, `go` toolchain mismatches (`< 1.24`), or building with the wrong Docker context (e.g., `services/file-check-worker/` instead of `services/`, breaking `../pkg`) fails `go mod download` / `go build` immediately (`exit 1`).
- CI dependency lint fails if `unidoc/unioffice`, `pdfcpu`, `go-clamd`, `go.uber.org/zap`, or direct `minio-go/v7` / `azblob` imports appear inside worker packages outside `services/pkg/storage`.

## Config / Env Vars
- Build/toolchain flags: `GOWORK=off` (Docker/CI), `CGO_ENABLED=0`, `GOOS=linux`, `GOPROXY`.
- Runtime probe port associated with this module: `HEALTH_ADDR=:8080` (`HEALTH_PORT=8080`); all DB, NATS, storage, ClamAV, and worker tuning env vars are documented in `services/file-check-worker/internal/config/config.go.md`.

## Test Notes
- **Module & isolated build verification (`MNT2`)**:
  - `cd services/file-check-worker && GOWORK=off go mod verify` (or `services/worker-file-check`) exits `0`.
  - `GOWORK=off go vet ./...` and `GOWORK=off go test ./...` pass without `services/go.work`.
  - `go list -m all` confirms `github.com/nustverse/nustverse/services/pkg` resolves to `../pkg`, `github.com/ledongthuc/pdf` is resolved, and `unioffice`, `pdfcpu`, `go-clamd`, and `go.uber.org/zap` are absent.
  - `CGO_ENABLED=0 GOWORK=off go build ./...` compiles statically with zero C toolchain or LibreOffice requirements.
