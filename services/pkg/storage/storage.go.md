# `services/pkg/storage/storage.go`

## Purpose
Defines the provider-agnostic object storage interface (`Client`), strict quarantine-vs-clean bucket boundary, canonical object key generator, path-traversal filename sanitizer, and presigned URL TTL/size invariants (`UPL2`, `UPL4`, `CHK7`, `RES2`, `RES3`, `SEC5`, `REL3`, `AGENTS.md`). Keeps relational metadata in PostgreSQL completely decoupled from MinIO S3 (local Docker/VPS) vs Azure Blob Storage SAS (AKS UAE North) implementations.

## Imports
- `context`
- `errors`
- `fmt`
- `io`
- `path`
- `path/filepath`
- `regexp`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package storage

type BucketKind string

const (
	BucketQuarantine BucketKind = "quarantine"
	BucketClean      BucketKind = "clean"
)

const (
	MaxFileBytes   int64         = 26214400         // 25 MiB (25 * 1024 * 1024), matches public.resource_files.byte_size CHECK
	MaxUploadTTL   time.Duration = 10 * time.Minute // matches public.upload_sessions CHECK
	MaxDownloadTTL time.Duration = 5 * time.Minute  // matches public.resource_downloads CHECK
)

type PresignedPut struct {
	URL       string            `json:"url"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers,omitempty"`
	ExpiresAt time.Time         `json:"expires_at"`
}

type PresignedGet struct {
	URL       string    `json:"url"`
	ExpiresAt time.Time `json:"expires_at"`
}

type ObjectStat struct {
	Key         string
	SizeBytes   int64
	ETag        string
	ContentType string
}

type Client interface {
	Provider() string
	ContainerName(bucket BucketKind) string
	PresignUpload(ctx context.Context, objectKey string, contentLength int64, contentType string, ttl time.Duration) (PresignedPut, error)
	PresignDownload(ctx context.Context, objectKey string, filename string, inline bool, ttl time.Duration) (PresignedGet, error)
	StatObject(ctx context.Context, bucket BucketKind, objectKey string) (ObjectStat, error)
	OpenObject(ctx context.Context, bucket BucketKind, objectKey string) (io.ReadCloser, ObjectStat, error)
	PromoteToClean(ctx context.Context, objectKey string) error
	DeleteObject(ctx context.Context, bucket BucketKind, objectKey string) error
}

var (
	ErrObjectNotFound      = errors.New("storage object not found")
	ErrInvalidTTL          = errors.New("storage presign ttl out of bounds")
	ErrInvalidKey          = errors.New("invalid storage object key")
	ErrSizeLimitExceed     = errors.New("object size exceeds 25 MiB limit")
	ErrUnsupportedProvider = errors.New("unsupported storage provider")
)

func NewClient(ctx context.Context, cfg config.StorageConfig) (Client, error)
func BuildObjectKey(resourceID, revisionID, fileID uuid.UUID, originalName string) string
func SanitizeFilename(name string) string
func ValidateObjectKey(key string) error
```

Internal helpers:
```go
var unsafeFilenameChars = regexp.MustCompile(`[^A-Za-z0-9._-]+`)

func hasControlChars(s string) bool
```

## Connections to Other Files
- Configured via `config.StorageConfig` from `services/pkg/config/config.go` (`infra/.env.example`).
- `NewClient` dispatches on `strings.ToLower(strings.TrimSpace(cfg.Provider))`:
  - `"minio"` -> `NewMinIOClient(cfg)` in `services/pkg/storage/minio.go`
  - `"azure_blob"` -> `NewAzureBlobClient(ctx, cfg)` in `services/pkg/storage/azureblob.go`
- Consumed via `storage.Client` interface by:
  - `services/resource/internal/service/upload_service.go` (`PresignUpload` to `BucketQuarantine`, `StatObject`, `DeleteObject`)
  - `services/resource/internal/service/resource_service.go` (`PresignDownload` from `BucketClean` only)
  - `services/moderation-search/internal/service/moderation_service.go` (`DeleteObject` on permanent admin resource deletion, `ADM3`)
  - `services/worker-file-check/internal/consumer/job_runner.go` (`OpenObject` from `BucketQuarantine`, `PromoteToClean`, `DeleteObject`)
- Direct `PresignedPut` contract aligns with `uploadFileToPresignedUrl` in `frontend/src/lib/api/client.ts` and `frontend/src/lib/api/types.ts`.

## Endpoints / Logic Owned
*(Shared storage abstraction package — exposes no HTTP routes directly.)*

- **Provider Factory (`NewClient`)**:
  - Verifies `cfg.QuarantineBucket != ""`, `cfg.CleanBucket != ""`, and `cfg.QuarantineBucket != cfg.CleanBucket` (fails fast if quarantine and clean share a container).
  - Dispatches `"minio"` -> `NewMinIOClient(cfg)` or `"azure_blob"` -> `NewAzureBlobClient(ctx, cfg)`; returns `ErrUnsupportedProvider` for anything else.
- **Security & Domain Guardrails (enforced by contract across every implementation)**:
  - `PresignUpload`:
    - Validates `ValidateObjectKey(objectKey)`, `0 < ttl && ttl <= MaxUploadTTL` (`10m`, `UPL4`), and `1 <= contentLength && contentLength <= MaxFileBytes` (`26,214,400` bytes, `UPL2`).
    - Targets **`BucketQuarantine` exclusively** (`CHK7`, `SEC5`).
    - Populates `PresignedPut.Headers` strictly with **browser-safe** required headers (`Content-Type` when non-empty; `x-ms-blob-type: BlockBlob` for Azure Blob). Must NOT require browsers to set forbidden `Content-Length` via XHR/fetch (size is verified server-side via `StatObject` in `UploadService.CompleteFileUpload`).
  - `PresignDownload`:
    - Validates `ValidateObjectKey(objectKey)` and `0 < ttl && ttl <= MaxDownloadTTL` (`5m`, `RES2`).
    - Targets **`BucketClean` exclusively** (`CHK7`: never serve quarantine; `SEC5`: private containers only).
    - Sets `Content-Disposition` (`inline; filename="<SanitizeFilename(filename)>"` for previewable `pdf`/`jpg`/`png` per `RES3`, `attachment; filename="..."` otherwise) and `X-Content-Type-Options: nosniff` where supported.
  - `PromoteToClean`: copies `BucketQuarantine/objectKey` -> `BucketClean/objectKey` and deletes the quarantine object; safe to retry idempotently if already promoted.
- **Canonical Key Layout & Sanitization (`BuildObjectKey`, `SanitizeFilename`, `ValidateObjectKey`)**:
  - `BuildObjectKey`: formats `resources/{resourceID}/revisions/{revisionID}/{fileID}/{SanitizeFilename(originalName)}`.
  - `SanitizeFilename`: normalizes backslashes (`\`) to `/` before `path.Base` (preventing Windows-path traversal on Linux containers), strips ASCII control characters, replaces characters outside `[A-Za-z0-9._-]` with `_`, trims leading `.` and `-` (preventing `.` / `..` / flag injection), truncates base name to `<= 120` bytes while preserving `filepath.Ext`, and defaults to `"file"` if empty.
  - `ValidateObjectKey`: rejects empty keys, leading or trailing `/`, `\` characters, `"."` or `".."` path segments, and control characters (`< 0x20` or `0x7f`).

## DB Tables & Columns Touched
- None directly; contracts mirror PostgreSQL schema constraints (`supabase/migrations/20261125000300` & `20261125000500`):
  - `public.resource_files` (`storage_provider`, `storage_container`, `object_key`, `storage_state` IN `('quarantine','clean','deleted')`, `byte_size` `BETWEEN 1 AND 26214400`, `UNIQUE(storage_provider, storage_container, object_key)`)
  - `public.upload_sessions` (`expires_at > created_at AND expires_at <= created_at + interval '10 minutes'`)
  - `public.resource_downloads` (`expires_at > created_at AND expires_at <= created_at + interval '5 minutes'`).

## Error Handling
- Pre-flight guardrails return `ErrInvalidKey`, `ErrInvalidTTL`, or `ErrSizeLimitExceed` before signing or performing network I/O.
- Unknown `Provider` returns `ErrUnsupportedProvider`.
- Implementations normalize S3 `NoSuchKey`/`NoSuchBucket` and Azure `BlobNotFound`/`ContainerNotFound` to `ErrObjectNotFound` so workers can treat missing quarantine objects during cleanup as idempotent.
- Never embeds access keys, secret keys, or raw SAS tokens in wrapped error messages or logs (`SEC8`).

## Config / Env Vars
- Consumes `config.StorageConfig` (`services/pkg/config/config.go`):
  - `STORAGE_PROVIDER` (`"minio"` | `"azure_blob"`)
  - `STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`
  - `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`
  - `STORAGE_QUARANTINE_BUCKET` (default `"quarantine"`), `STORAGE_CLEAN_BUCKET` (default `"resources"`)
  - `UPLOAD_URL_TTL` (default `10m`, max `10m`), `DOWNLOAD_URL_TTL` (default `5m`, max `5m`).

## Test Notes
- Unit tests (`storage_test.go`):
  - `BuildObjectKey` strips Unix and Windows path traversal (`../../etc/passwd` -> `passwd`, `C:\temp\notes 1.pdf` -> `notes_1.pdf`), strips NUL bytes, truncates long filenames while preserving `.pdf`, and defaults `"..."` to `"file"`.
  - `ValidateObjectKey` rejects `""`, `"/resources/a"`, `"resources/../secret"`, `"a\\b"`, and control bytes.
  - `NewClient` rejects `QuarantineBucket == CleanBucket` and unknown `Provider: "s3"`.
  - Shared contract test suite (run against MinIO / Azurite or mock `Client`): `PresignUpload` rejects `11m` and `26214401` bytes; `PresignDownload` rejects `6m`; `PromoteToClean` is idempotent on retry.
