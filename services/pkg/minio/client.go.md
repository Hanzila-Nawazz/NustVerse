# `services/pkg/minio/client.go`

## Purpose
MinIO S3 client wrapper and presigned URL / quarantine-to-clean object lifecycle helpers (`UPL4`, `CHK1`, `CHK7`, `RES2`, `RES3`, `SEC5`, `REL3`, `AGENTS.md`). Implements private quarantine direct-upload presigning (`<= 10m`), private clean-bucket download/preview presigning (`<= 5m`), object stat/streaming for worker scans, idempotent quarantine-to-clean promotion, and quarantine deletion of infected/rejected files.

**Architectural & Contradiction Reconciliation**:
- **Canonical storage abstraction (`services/pkg/storage/storage.go` & `services/pkg/storage/minio.go`)**:
  - Per `AGENTS.md`, `PROJECT_CONTEXT.md`, and `blueprint/CHECKLIST.md`, NustVerse keeps application services and relational schemas independent of the object storage provider (`MinIO` in local Docker Compose vs `Azure Blob SAS` in AKS UAE North).
  - The canonical storage layer lives in **`services/pkg/storage`** (`storage.Client` interface in `storage.go`, `MinIOClient` in `minio.go`, `AzureBlobClient` in `azureblob.go`). `services/pkg/minio/client.go` is the earlier MinIO-only thin-draft path; if retained as a MinIO-specific subpackage or compatibility shim, it **must** delegate to or match `services/pkg/storage/minio.go` and enforce the exact guardrails below rather than being imported directly by `services/resource` handlers or PostgreSQL repositories.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Dual internal/public endpoint signing (`STORAGE_ENDPOINT` vs `STORAGE_PUBLIC_ENDPOINT`)**: Earlier stub accepted a single `endpoint` and validated connectivity via `BucketExists` at startup. Inside Docker Compose, Go services connect to `minio:9000` internally while browsers upload/download via `http://127.0.0.1:9000`. Using `minio:9000` to sign AWS SigV4 URLs breaks browser requests due to `Host` header mismatch. `NewClient` constructs an `internal` client (`STORAGE_ENDPOINT`) and a `signer` client (`STORAGE_PUBLIC_ENDPOINT`, explicit `Region`, `minio.BucketLookupPath` path-style URLs).
  2. **Canonical object key format (`services/pkg/storage/storage.go`)**: Replaces `{userID}/{resourceID}/{revisionID}/{filename}` with **`resources/{resourceID}/revisions/{revisionID}/{fileID}/{SanitizeFilename(originalName)}`** (`BuildObjectKey` / `ValidateObjectKey`), preventing path traversal (`..`, leading `/`) and capping filenames at `120` bytes while preserving extension.
  3. **Configurable, verified-distinct bucket names (`STORAGE_QUARANTINE_BUCKET` & `STORAGE_CLEAN_BUCKET`)**: Replaces hardcoded `"quarantine"` and `"resources"` strings with `cfg.QuarantineBucket` (local Compose default `"quarantine"`, AKS `"nustverse-quarantine"`) and `cfg.CleanBucket` (local Compose default `"resources"`, AKS `"nustverse-clean"`), failing startup if both equal each other.
  4. **Enforces TTL & size guardrails in code (`UPL4`, `RES2`, `CHK7`, `SEC5`)**:
     - `PresignedUploadURL`: MUST sign **only** against the quarantine bucket, validate `0 < expires <= 10*time.Minute` (`ErrInvalidTTL`), and enforce `1 <= contentLength <= 26214400` (`MaxFileBytes`, `ErrSizeLimitExceed`).
     - `PresignedDownloadURL`: MUST sign **only** against the clean bucket (never accepts an arbitrary bucket override so quarantine files can never be served per `CHK7`), enforce `0 < expires <= 5*time.Minute` (`ErrInvalidTTL`), and set `response-content-disposition` (`inline; filename="..."` for PDF/JPG/PNG preview per `RES3`, `attachment; filename="..."` otherwise).
  5. **Adds `StatObject` and `OpenObject` + idempotent `MoveObject` (`PromoteToClean`)**: `UploadService.CompleteFileUpload` needs `StatObject` to verify uploaded byte size in quarantine before submission, and `worker-file-check` needs `OpenObject` to stream quarantine objects without loading whole files into memory. `MoveObject` / `PromoteToClean` treats missing source + existing destination as `nil` (idempotent retry safety).
  6. **Bucket provisioning belongs in `infra/minio/init.sh` (or explicit `EnsureBuckets` with private-only policy)**: Production/local containers never rely on anonymous policies; `EnsureBuckets` creates buckets with zero public access (`SEC5`) and never grants anonymous read.

## Imports
- `context`
- `errors`
- `fmt`
- `io`
- `net/http`
- `net/url`
- `path`
- `regexp`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/minio/minio-go/v7`
- `github.com/minio/minio-go/v7/pkg/credentials`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package minio

const (
	MaxFileBytes   int64         = 26214400 // 25 MiB (UPL2/CHK1, matches resource_files.byte_size)
	MaxUploadTTL   time.Duration = 10 * time.Minute // UPL4, matches upload_sessions.expires_at
	MaxDownloadTTL time.Duration = 5 * time.Minute  // RES2, matches resource_downloads.expires_at
)

var (
	ErrObjectNotFound  = errors.New("storage object not found")
	ErrInvalidTTL      = errors.New("storage presign ttl out of bounds")
	ErrInvalidKey      = errors.New("invalid storage object key")
	ErrSizeLimitExceed = errors.New("object size exceeds 25 MiB limit")
)

type BucketKind string

const (
	BucketQuarantine BucketKind = "quarantine"
	BucketClean      BucketKind = "clean"
)

type ObjectStat struct {
	Key         string
	SizeBytes   int64
	ETag        string
	ContentType string
}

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

type Client struct {
	internal         *minio.Client
	signer           *minio.Client
	quarantineBucket string
	cleanBucket      string
}

func NewClient(cfg config.StorageConfig) (*Client, error)
func NewClientWithParams(endpoint, publicEndpoint, region, accessKey, secretKey, quarantineBucket, cleanBucket string, useSSL bool) (*Client, error)
func (c *Client) Provider() string
func (c *Client) ContainerName(bucket BucketKind) string
func (c *Client) EnsureBuckets(ctx context.Context) error
func (c *Client) PresignedUploadURL(ctx context.Context, objectKey string, contentLength int64, contentType string, expires time.Duration) (PresignedPut, error)
func (c *Client) PresignedDownloadURL(ctx context.Context, objectKey string, filename string, inline bool, expires time.Duration) (PresignedGet, error)
func (c *Client) StatObject(ctx context.Context, bucket BucketKind, objectKey string) (ObjectStat, error)
func (c *Client) OpenObject(ctx context.Context, bucket BucketKind, objectKey string) (io.ReadCloser, ObjectStat, error)
func (c *Client) MoveObject(ctx context.Context, objectKey string) error
func (c *Client) DeleteObject(ctx context.Context, bucket BucketKind, objectKey string) error

func BuildObjectKey(resourceID, revisionID, fileID uuid.UUID, originalName string) string
func SanitizeFilename(name string) string
func ValidateObjectKey(key string) error
```

Internal helpers:
```go
func (c *Client) resolveBucket(kind BucketKind) (string, error)
func mapMinIOError(err error) error
func newSDKClient(rawEndpoint, region, accessKey, secretKey string, defaultSSL bool) (*minio.Client, error)
```

## Connections to Other Files
- Canonical equivalent / target for consolidation: `services/pkg/storage/minio.go` and `services/pkg/storage/storage.go` (alongside `services/pkg/storage/azureblob.go`).
- Configured via `config.StorageConfig` from `services/pkg/config/config.go` (`STORAGE_ENDPOINT`, `STORAGE_PUBLIC_ENDPOINT`, `STORAGE_REGION`, `STORAGE_USE_SSL`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`).
- Bucket initialization in local Compose is performed idempotently by `infra/minio/init.sh` (using `mc anonymous set none` on both buckets).
- Consumed (via `storage.Client` in canonical services or via this package in legacy drafts) by:
  - `services/resource/internal/service/upload_service.go` / `services/resource/internal/service/storage.go` (`PresignedUploadURL`, `StatObject`, `DeleteObject`)
  - `services/resource/internal/service/resource_service.go` (`PresignedDownloadURL` on `BucketClean` only)
  - `services/worker-file-check/internal/consumer/job_runner.go` / `services/file-check-worker/internal/worker/consumer.go` (`OpenObject` from `BucketQuarantine`, `MoveObject` to `BucketClean`, `DeleteObject` on infected/invalid uploads)
  - `services/moderation-search/internal/service/moderation_service.go` (`DeleteObject` for `ADM3` permanent admin removal).

## Endpoints / Logic Owned
*(Shared Go library package — owns no HTTP routes directly.)*
- **`NewClient` / `NewClientWithParams`**:
  - Validates `endpoint`, `accessKey`, `secretKey`, and `quarantineBucket != cleanBucket` (defaulting `region` to `"us-east-1"` if empty so `signer` signs offline without bucket-region network calls).
  - Initializes `internal` with `credentials.NewStaticV4` and `BucketLookup: minio.BucketLookupPath`.
  - If `publicEndpoint` is set and differs from `endpoint`, parses its scheme (`https` -> `Secure: true`) and host into `signer`; otherwise `signer = internal`.
- **`EnsureBuckets(ctx)`**:
  - Checks `BucketExists` for `quarantineBucket` and `cleanBucket`, calling `MakeBucket` if missing (without setting any public policy; used only in tests/dev bootstrap, while `infra/minio/init.sh` runs in Compose).
- **`PresignedUploadURL` (`UPL2`, `UPL4`, `SEC5`)**:
  - Validates `ValidateObjectKey(objectKey)`, `0 < expires <= MaxUploadTTL` (`10m`), and `1 <= contentLength <= MaxFileBytes` (`25 MiB`).
  - Signs HTTP `PUT` via `c.signer.PresignHeader` against `c.quarantineBucket` with `Content-Type` header (when non-empty).
- **`PresignedDownloadURL` (`RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Validates `ValidateObjectKey(objectKey)` and `0 < expires <= MaxDownloadTTL` (`5m`).
  - Builds `response-content-disposition` (`inline; filename="..."` or `attachment; filename="..."` using `SanitizeFilename(filename)`) and signs HTTP `GET` via `c.signer.PresignedGetObject` against `c.cleanBucket` **only** (never `quarantineBucket`).
- **`StatObject` / `OpenObject`**:
  - Resolves bucket via `resolveBucket(bucket)` and validates `objectKey`. `OpenObject` closes the stream if `obj.Stat()` fails to prevent connection leaks.
- **`MoveObject` (`PromoteToClean`, `CHK1`)**:
  - Copies `quarantineBucket/objectKey` -> `cleanBucket/objectKey` via `c.internal.CopyObject`, then deletes `quarantineBucket/objectKey` via `RemoveObject`. If source returns `NoSuchKey` and destination already exists in `cleanBucket`, returns `nil` for idempotent worker retries.
- **`DeleteObject`**:
  - Removes `objectKey` from the resolved bucket; treats missing key (`NoSuchKey`) cleanly when mapped via `ErrObjectNotFound` or idempotent cleanup.
- **`BuildObjectKey` / `SanitizeFilename` / `ValidateObjectKey`**:
  - Formats `resources/{resourceID}/revisions/{revisionID}/{fileID}/{SanitizeFilename(originalName)}` and rejects empty keys, leading `/`, `..` segments, and control characters.

## DB Tables & Columns Touched
- None directly; outputs align with:
  - `public.resource_files` (`storage_provider` = `"minio"`, `storage_container`, `object_key`, `storage_state` IN `('quarantine','clean','deleted')`, `byte_size` BETWEEN `1` AND `26214400`)
  - `public.upload_sessions` (`expires_at <= created_at + interval '10 minutes'`)
  - `public.resource_downloads` (`expires_at <= created_at + interval '5 minutes'`).

## Error Handling
- Pre-flight validation returns `ErrInvalidKey`, `ErrInvalidTTL`, or `ErrSizeLimitExceed` without calling MinIO.
- S3 `NoSuchKey` / `NoSuchBucket` errors map to `ErrObjectNotFound`.
- Transport/signing errors wrap bucket/object context only and **never** include `accessKey`, `secretKey`, or presigned query signatures in logs or error strings (`SEC8`).

## Config / Env Vars
- `STORAGE_PROVIDER` (expected `"minio"`)
- `STORAGE_ENDPOINT` (fallback `MINIO_ENDPOINT`, e.g., `minio:9000`)
- `STORAGE_PUBLIC_ENDPOINT` (e.g., `http://127.0.0.1:9000` for browser SigV4 host matching)
- `STORAGE_REGION` (default `us-east-1`)
- `STORAGE_USE_SSL` (fallback `MINIO_USE_SSL`, default `false` local, `true` prod)
- `STORAGE_ACCESS_KEY` (fallback `MINIO_ROOT_USER` / `MINIO_ACCESS_KEY`)
- `STORAGE_SECRET_KEY` (fallback `MINIO_ROOT_PASSWORD` / `MINIO_SECRET_KEY`)
- `STORAGE_QUARANTINE_BUCKET` (default `quarantine` local)
- `STORAGE_CLEAN_BUCKET` (default `resources` local)
- `UPLOAD_URL_TTL` (default `10m`, max `10m`)
- `DOWNLOAD_URL_TTL` (default `5m`, max `5m`)

## Test Notes
- Unit tests (`client_test.go`):
  - `PresignedUploadURL` rejects `expires = 11m` (`ErrInvalidTTL`), `contentLength = 0` or `26214401` (`ErrSizeLimitExceed`), and `../secret.pdf` (`ErrInvalidKey`).
  - `PresignedDownloadURL` rejects `expires = 6m` (`ErrInvalidTTL`), always targets `cleanBucket`, and sets `inline` vs `attachment` with sanitized filename.
  - `NewClientWithParams` rejects `quarantineBucket == cleanBucket` and signs URLs with `publicEndpoint` host when set.
  - `BuildObjectKey` produces `resources/{resID}/revisions/{revID}/{fileID}/lecture_1.pdf` and strips directory traversal.
- Integration tests (against disposable MinIO container):
  - Upload via `PresignedPut` -> `StatObject` verifies byte size -> `MoveObject` promotes to clean and removes from quarantine -> repeated `MoveObject` succeeds idempotently -> `PresignedGet` downloads object while unauthenticated bucket GET returns `403`.
