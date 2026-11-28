# `services/resource/internal/service/storage.go`

## Purpose
Quarantine-safe, provider-agnostic object-storage facade inside `services/resource` (`UPL4`, `RES2`, `RES3`, `CHK7`, `SEC5`, `AGENTS.md`). Wraps `services/pkg/storage` (`storage.Client` supporting both local MinIO S3 and AKS Azure Blob SAS) to generate `<= 10m` quarantine direct-upload presigned `PUT`s, verify uploaded object existence/size in quarantine, clean up removed/abandoned draft quarantine objects, and issue `<= 5m` clean-bucket download/preview presigned `GET`s—while strictly forbidding quarantine downloads or object promotion inside the HTTP service tier.

**Architectural & Contradiction Reconciliation**:
- **Reconciles direct `storage.Client` injection (`upload_service.go`, `resource_service.go`, `cmd/server/main.go`) vs wrapper (`cmd/main.go`)**:
  - In `services/resource/cmd/server/main.go.md`, `upload_service.go.md`, and `resource_service.go.md`, `UploadService` and `ResourceService` inject `storage.Client` (`services/pkg/storage/storage.go`) + `config.StorageConfig` directly.
  - If `services/resource/internal/service/storage.go` is retained as a domain-restricted service wrapper (per legacy `cmd/main.go`), it **must** wrap `storage.Client` (`services/pkg/storage/storage.go`) rather than `pkg/minio`, and must enforce the exact contracts below.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Replaces `pkg/minio` coupling with `services/pkg/storage` (`AGENTS.md`, `PROJECT_CONTEXT.md`)**: Eliminates direct MinIO SDK dependency so local Docker Compose (`MinIO`) and AKS UAE North (`Azure Blob SAS`) switch purely via `STORAGE_PROVIDER`.
  2. **Removes `MoveToResources` from `services/resource` (`CHK1-7`, `job_runner.go.md`)**: Moving/promoting files from quarantine to clean (`PromoteToClean`) belongs **exclusively** to `services/worker-file-check` after magic-byte, ClamAV, hash, and extraction checks pass. The HTTP `resource` service must never promote unverified uploads!
  3. **Removes arbitrary `bucket` parameter from `PresignedDownloadURL` (`CHK7`, `SEC5`)**: Accepting `bucket string` on downloads risked serving `quarantine` objects. `PresignCleanDownload` hardcodes `storage.BucketClean`, enforces `0 < ttl <= 5m`, and forwards `filename` + `inline` (`Content-Disposition: inline` for PDF/JPG/PNG preview per `RES3`, `attachment` otherwise).
  4. **Fixes `PresignedUploadURL` signature & return type (`UPL4`, `azureblob.go.md`)**: Returns `(objectKey string, put storage.PresignedPut, err error)` (including required HTTP headers such as `x-ms-blob-type: BlockBlob` for Azure Blob SAS), validates `1 <= byteSize <= storage.MaxFileBytes` (`26,214,400` bytes = 25 MiB), and enforces `0 < ttl <= 10m`.
  5. **Fixes canonical object key format (`services/pkg/storage/storage.go.md`)**: Replaces `{userID}/{resourceID}/{revisionID}/{filename_200}` with `storage.BuildObjectKey(resourceID, revisionID, fileID, originalName)` -> **`resources/{resourceID}/revisions/{revisionID}/{fileID}/{SanitizeFilename(originalName)}`** (`120`-byte sanitized filename cap preserving extension).
  6. **Fixes bucket names (`config.StorageConfig`)**: Replaces hardcoded `"quarantine"` / `"resources"` strings with `cfg.QuarantineBucket` (default `"nustverse-quarantine"`) and `cfg.CleanBucket` (default `"nustverse-clean"`), persisted via `Provider()` and `ContainerName(...)` into `public.resource_files`.

## Imports
- `context`
- `errors`
- `fmt`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/config`
- `github.com/nustverse/nustverse/services/pkg/storage`

## Exports
```go
package service

type StorageService interface {
	Provider() string
	QuarantineContainer() string
	CleanContainer() string
	PresignQuarantineUpload(
		ctx context.Context,
		resourceID, revisionID, fileID uuid.UUID,
		originalName string,
		byteSize int64,
		contentType string,
	) (objectKey string, put storage.PresignedPut, err error)
	StatQuarantineObject(ctx context.Context, objectKey string) (storage.ObjectStat, error)
	DeleteQuarantineObject(ctx context.Context, objectKey string) error
	PresignCleanDownload(
		ctx context.Context,
		objectKey, filename string,
		inline bool,
	) (storage.PresignedGet, error)
}

type ResourceStorage struct {
	client storage.Client
	cfg    config.StorageConfig
}

func NewResourceStorage(client storage.Client, cfg config.StorageConfig) (*ResourceStorage, error)
func (s *ResourceStorage) Provider() string
func (s *ResourceStorage) QuarantineContainer() string
func (s *ResourceStorage) CleanContainer() string
func (s *ResourceStorage) PresignQuarantineUpload(ctx context.Context, resourceID, revisionID, fileID uuid.UUID, originalName string, byteSize int64, contentType string) (string, storage.PresignedPut, error)
func (s *ResourceStorage) StatQuarantineObject(ctx context.Context, objectKey string) (storage.ObjectStat, error)
func (s *ResourceStorage) DeleteQuarantineObject(ctx context.Context, objectKey string) error
func (s *ResourceStorage) PresignCleanDownload(ctx context.Context, objectKey, filename string, inline bool) (storage.PresignedGet, error)
```

Internal helpers:
```go
func clampUploadTTL(ttl time.Duration) (time.Duration, error)
func clampDownloadTTL(ttl time.Duration) (time.Duration, error)
```

## Connections to Other Files
- Wraps `storage.Client`, `storage.BuildObjectKey`, `storage.ValidateObjectKey`, `storage.MaxFileBytes`, `storage.BucketQuarantine`, `storage.BucketClean`, `storage.PresignedPut`, `storage.PresignedGet`, `storage.ObjectStat`, and sentinel errors from `services/pkg/storage/storage.go` (implemented by `services/pkg/storage/minio.go` and `services/pkg/storage/azureblob.go`).
- Configured via `config.StorageConfig` from `services/pkg/config/config.go`.
- Consumed by `services/resource/internal/service/upload_service.go` (`PresignQuarantineUpload`, `StatQuarantineObject`, `DeleteQuarantineObject`) and `services/resource/internal/service/resource_service.go` (`PresignCleanDownload`).
- Persists `Provider()` and `QuarantineContainer()` into `public.resource_files` via `services/resource/internal/repository/resource_repo.go`.
- Quarantine-to-clean promotion (`PromoteToClean`) and infected-file deletion live separately in `services/worker-file-check/internal/consumer/job_runner.go`.

## Endpoints / Logic Owned
*(Service helper — owns no HTTP routes directly; enforces storage boundaries for `/upload-urls`, `/complete`, `/draft`, `/files/{fileId}`, and `/download-url`.)*

- **`NewResourceStorage`**:
  - Rejects `client == nil` and verifies `0 < cfg.UploadURLTTL <= 10*time.Minute` (`UPL4`), `0 < cfg.DownloadURLTTL <= 5*time.Minute` (`RES2`), and `client.ContainerName(storage.BucketQuarantine) != client.ContainerName(storage.BucketClean)` (`CHK7`, `SEC5`).
- **`PresignQuarantineUpload` (`UPL2`, `UPL4`, `SEC5`)**:
  - Validates `resourceID`, `revisionID`, `fileID` are non-nil UUIDs and `1 <= byteSize <= storage.MaxFileBytes` (`26,214,400`).
  - Builds canonical key `objectKey := storage.BuildObjectKey(resourceID, revisionID, fileID, originalName)` (`resources/{resourceID}/revisions/{revisionID}/{fileID}/{sanitized}`).
  - Calls `s.client.PresignUpload(ctx, objectKey, byteSize, contentType, s.cfg.UploadURLTTL)` targeting `storage.BucketQuarantine` exclusively.
- **`StatQuarantineObject` (`UPL4`)**:
  - Validates `storage.ValidateObjectKey(objectKey)` and calls `s.client.StatObject(ctx, storage.BucketQuarantine, objectKey)` so `UploadService.CompleteFileUpload` confirms the uploaded object exists and matches declared `byte_size` before allowing submission.
- **`DeleteQuarantineObject` (`UPL5`)**:
  - Validates `storage.ValidateObjectKey(objectKey)` and calls `s.client.DeleteObject(ctx, storage.BucketQuarantine, objectKey)`, treating `storage.ErrObjectNotFound` as `nil` (idempotent cleanup when deleting drafts or removing draft file slots).
- **`PresignCleanDownload` (`RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Validates `storage.ValidateObjectKey(objectKey)` and `filename != ""`.
  - Calls `s.client.PresignDownload(ctx, objectKey, filename, inline, s.cfg.DownloadURLTTL)` targeting `storage.BucketClean` exclusively—never `BucketQuarantine`.

## DB Tables & Columns Touched
- None directly; `Provider()`, `QuarantineContainer()`, and generated `objectKey` values populate `public.resource_files` (`storage_provider`, `storage_container`, `object_key`, `storage_state`, `byte_size`), while `UploadURLTTL` (`<= 10m`) and `DownloadURLTTL` (`<= 5m`) match the `CHECK` constraints on `public.upload_sessions` (`expires_at`) and `public.resource_downloads` (`expires_at`).

## Error Handling
- Rejects `nil` storage client, invalid/traversal object keys (`storage.ErrInvalidKey`), out-of-bounds TTLs (`storage.ErrInvalidTTL`: upload `> 10m`, download `> 5m`), or oversized uploads (`storage.ErrSizeLimitExceed`: `> 25 MiB`) before issuing storage SDK calls.
- Propagates `storage.ErrObjectNotFound` from `StatQuarantineObject` so `UploadService.CompleteFileUpload` maps it to `422 upload_missing_object`.
- Swallows `storage.ErrObjectNotFound` in `DeleteQuarantineObject` for idempotent draft/slot deletion.
- Never logs presigned URLs, SAS signatures, `STORAGE_ACCESS_KEY`, or `STORAGE_SECRET_KEY` (`SEC8`).

## Config / Env Vars
- Consumes via `config.StorageConfig` (`services/pkg/config/config.go`):
  - `STORAGE_PROVIDER` (`"minio"` | `"azure_blob"`)
  - `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`
  - `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`
  - `STORAGE_QUARANTINE_BUCKET` (default `"nustverse-quarantine"`)
  - `STORAGE_CLEAN_BUCKET` (default `"nustverse-clean"`)
  - `UPLOAD_URL_TTL` (default `10m`, max `10m` per `UPL4`)
  - `DOWNLOAD_URL_TTL` (default `5m`, max `5m` per `RES2`)

## Test Notes
- Unit tests (`storage_test.go`) with mock `storage.Client`:
  - `NewResourceStorage` fails if `UploadURLTTL > 10m`, `DownloadURLTTL > 5m`, or quarantine/clean containers match.
  - `PresignQuarantineUpload` enforces `storage.MaxFileBytes` (`26,214,400`), generates `resources/{resourceID}/revisions/{revisionID}/{fileID}/...`, strips `../` traversal, and signs strictly against quarantine.
  - `PresignCleanDownload` delegates `inline` (`true`/`false`), never accepts a bucket override, and rejects keys failing `storage.ValidateObjectKey`.
  - `DeleteQuarantineObject` returns `nil` when underlying `DeleteObject` returns `storage.ErrObjectNotFound`, while `StatQuarantineObject` propagates `storage.ErrObjectNotFound`.
