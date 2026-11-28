# `services/pkg/storage/minio.go`

## Purpose
Implements the `storage.Client` interface (`services/pkg/storage/storage.go`) using the MinIO Go S3 SDK (`github.com/minio/minio-go/v7`) for local Docker Compose and single-VPS deployments (`SRS.md`, `UPL2`, `UPL4`, `CHK7`, `RES2`, `RES3`, `SEC5`, `SEC8`, `REL3`, `AGENTS.md`). Separates internal container-to-MinIO networking (`STORAGE_ENDPOINT`, e.g., `minio:9000`) from the browser-reachable endpoint (`STORAGE_PUBLIC_ENDPOINT`, e.g., `http://127.0.0.1:9000`) used for AWS SigV4 presigned URLs so direct browser `PUT` uploads and `GET` downloads/previews validate their `Host` signature without exposing credentials or routing bytes through Go services.

**Architectural & Contradiction Reconciliation**:
- **Canonical `config.StorageConfig` (`services/pkg/storage/storage.go.md`, `infra/.env.example.md`)**: Consumes `config.StorageConfig` (`Endpoint`, `PublicEndpoint`, `Region`, `UseSSL`, `AccessKeyID`, `SecretAccessKey`, `QuarantineBucket`, `CleanBucket`, `UploadURLTTL`, `DownloadURLTTL`) rather than the legacy `Base.MinIOEndpoint` stub in `services/pkg/config/config.go.md` or deprecated `services/pkg/minio/client.go.md`.
- **Parity with `AzureBlobClient` (`services/pkg/storage/azureblob.go.md`)**: Enforces identical pre-flight invariants (`ValidateObjectKey`, `MaxUploadTTL = 10m`, `MaxDownloadTTL = 5m`, `MaxFileBytes = 25 MiB`), `BucketQuarantine` vs `BucketClean` separation, idempotent `PromoteToClean`, and `ErrObjectNotFound` normalization.

## Imports
- `context`
- `errors`
- `fmt`
- `io`
- `net/http`
- `net/url`
- `strings`
- `time`
- `github.com/minio/minio-go/v7`
- `github.com/minio/minio-go/v7/pkg/credentials`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package storage

type MinIOClient struct {
	internal *minio.Client
	signer   *minio.Client // Uses PublicEndpoint when configured so SigV4 Host header matches browser URL
	cfg      config.StorageConfig
}

func NewMinIOClient(cfg config.StorageConfig) (*MinIOClient, error)
func (c *MinIOClient) Provider() string
func (c *MinIOClient) ContainerName(bucket BucketKind) string
func (c *MinIOClient) EnsureBuckets(ctx context.Context) error
func (c *MinIOClient) PresignUpload(ctx context.Context, objectKey string, contentLength int64, contentType string, ttl time.Duration) (PresignedPut, error)
func (c *MinIOClient) PresignDownload(ctx context.Context, objectKey string, filename string, inline bool, ttl time.Duration) (PresignedGet, error)
func (c *MinIOClient) StatObject(ctx context.Context, bucket BucketKind, objectKey string) (ObjectStat, error)
func (c *MinIOClient) OpenObject(ctx context.Context, bucket BucketKind, objectKey string) (io.ReadCloser, ObjectStat, error)
func (c *MinIOClient) PromoteToClean(ctx context.Context, objectKey string) error
func (c *MinIOClient) DeleteObject(ctx context.Context, bucket BucketKind, objectKey string) error
```

Internal helpers:
```go
func parseMinIOEndpoint(raw string, defaultSSL bool) (host string, secure bool, err error)
func (c *MinIOClient) resolveBucket(bucket BucketKind) (string, error)
func mapMinIOError(err error) error
```

## Connections to Other Files
- Implements `storage.Client` defined in `services/pkg/storage/storage.go` and instantiated by `storage.NewClient` when `STORAGE_PROVIDER=minio`.
- Mirrors `services/pkg/storage/azureblob.go` so domain services and workers never import MinIO or Azure SDKs directly (`AGENTS.md`).
- Configured via `config.StorageConfig` (`services/pkg/config/config.go`, `infra/.env.example`).
- Provisioned locally by `infra/minio/init.sh` (creates private `quarantine` and `resources` buckets with zero anonymous/public policy).
- Consumed via `storage.Client` by:
  - `services/resource/internal/service/upload_service.go` (`PresignUpload` to `BucketQuarantine`, `StatObject`, `DeleteObject`)
  - `services/resource/internal/service/resource_service.go` (`PresignDownload` from `BucketClean`)
  - `services/moderation-search/internal/service/moderation_service.go` (`DeleteObject` on permanent admin deletion, `ADM3`)
  - `services/worker-file-check/internal/consumer/job_runner.go` (`OpenObject` from `BucketQuarantine`, `PromoteToClean`, `DeleteObject`).
- Signed URLs align with `uploadFileToPresignedUrl` in `frontend/src/lib/api/client.ts` and `<PreviewViewer />` in `frontend/src/components/resource/PreviewViewer.tsx`.

## Endpoints / Logic Owned
*(Shared storage implementation — exposes no HTTP routes directly.)*

- **Client Construction (`NewMinIOClient`)**:
  - Validates `strings.TrimSpace(cfg.Endpoint) != ""`, `cfg.AccessKeyID != ""`, `cfg.SecretAccessKey != ""`, `cfg.QuarantineBucket != ""`, `cfg.CleanBucket != ""`, and `cfg.QuarantineBucket != cfg.CleanBucket` (fails fast if quarantine and clean buckets collide).
  - Defaults `region := cfg.Region` to `"us-east-1"` when empty.
  - Parses `cfg.Endpoint` via `parseMinIOEndpoint` (accepts `host:port` or `http(s)://host:port`, rejecting paths/query strings) and constructs `internal` with `credentials.NewStaticV4(cfg.AccessKeyID, cfg.SecretAccessKey, "")`, `Region: region`, and `BucketLookup: minio.BucketLookupPath` (path-style avoids wildcard DNS in Docker/VPS setups).
  - If `strings.TrimSpace(cfg.PublicEndpoint) != ""`, parses `PublicEndpoint` (`https` -> `Secure: true`, `http` -> `Secure: false`) and initializes `signer` with explicit `Region: region` (explicit region prevents `PresignHeader`/`PresignedGetObject` from performing a `GetBucketLocation` HTTP call against the public host during offline/browser URL signing). Otherwise `signer = internal`.
- **Metadata & Private Bucket Bootstrap (`Provider`, `ContainerName`, `EnsureBuckets`)**:
  - `Provider()` returns `"minio"`.
  - `ContainerName(bucket)` maps `BucketQuarantine` -> `c.cfg.QuarantineBucket`, `BucketClean` -> `c.cfg.CleanBucket`, returning `""` for unknown kinds.
  - `EnsureBuckets(ctx)`: optional dev/bootstrap helper calling `BucketExists` + `MakeBucket` for `QuarantineBucket` and `CleanBucket` without ever setting a public/anonymous bucket policy (`SEC5`).
- **Direct Quarantine Upload Presigning (`PresignUpload`, `UPL2`, `UPL4`, `SEC5`)**:
  - Calls `ValidateObjectKey(objectKey)` (`ErrInvalidKey`).
  - Enforces `0 < ttl && ttl <= MaxUploadTTL` (`10 * time.Minute` -> `ErrInvalidTTL`) and `1 <= contentLength && contentLength <= MaxFileBytes` (`26,214,400` -> `ErrSizeLimitExceed`).
  - Builds optional `extraHeaders := http.Header{}` with `Content-Type` ONLY when `strings.TrimSpace(contentType) != ""` (never sets `Content-Length` as a signed header because browsers block manual `Content-Length` headers on XHR/fetch; size is verified afterward via `StatObject` in `UploadService.CompleteFileUpload`).
  - Calls `c.signer.PresignHeader(ctx, http.MethodPut, c.cfg.QuarantineBucket, objectKey, ttl, nil, extraHeaders)` targeting **`QuarantineBucket` exclusively**.
  - Returns `PresignedPut{URL: u.String(), Method: http.MethodPut, Headers: flatHeaders, ExpiresAt: time.Now().UTC().Add(ttl)}`.
- **Clean-Bucket Download / Preview Presigning (`PresignDownload`, `RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Calls `ValidateObjectKey(objectKey)` (`ErrInvalidKey`).
  - Enforces `0 < ttl && ttl <= MaxDownloadTTL` (`5 * time.Minute` -> `ErrInvalidTTL`).
  - Sets `disposition := "attachment"` (or `"inline"` when `inline == true` for `pdf`/`jpg`/`png` enforced by `ResourceService`), building `reqParams := url.Values{}` with `reqParams.Set("response-content-disposition", fmt.Sprintf("%s; filename=%q", disposition, SanitizeFilename(filename)))`.
  - Calls `c.signer.PresignedGetObject(ctx, c.cfg.CleanBucket, objectKey, ttl, reqParams)` targeting **`CleanBucket` exclusively** (never `QuarantineBucket`).
  - Returns `PresignedGet{URL: u.String(), ExpiresAt: time.Now().UTC().Add(ttl)}`.
- **Object Inspection & Streaming (`StatObject`, `OpenObject`)**:
  - Resolves bucket via `resolveBucket(bucket)` and checks `ValidateObjectKey(objectKey)`.
  - `StatObject`: calls `c.internal.StatObject(ctx, bucketName, objectKey, minio.StatObjectOptions{})` returning `ObjectStat{Key, SizeBytes, ETag, ContentType}`.
  - `OpenObject`: calls `c.internal.GetObject(ctx, bucketName, objectKey, minio.GetObjectOptions{})`, immediately calls `stat, err := obj.Stat()` so `NoSuchKey` fails fast inside `OpenObject` rather than lazily on first `Read()` (closing `obj` on `Stat` error to prevent connection leaks), and returns `(obj, ObjectStat{...}, nil)`.
- **Quarantine-to-Clean Promotion (`PromoteToClean`, `CHK7`)**:
  - Validates `objectKey`.
  - Checks `_, err := c.StatObject(ctx, BucketQuarantine, objectKey)`:
    - If `errors.Is(err, ErrObjectNotFound)`: checks `c.StatObject(ctx, BucketClean, objectKey)` — if already present in `CleanBucket`, returns `nil` (idempotent crash recovery between copy and delete); otherwise returns `ErrObjectNotFound`.
  - Copies `QuarantineBucket/objectKey` -> `CleanBucket/objectKey` via `c.internal.CopyObject(ctx, minio.CopyDestOptions{Bucket: c.cfg.CleanBucket, Object: objectKey}, minio.CopySrcOptions{Bucket: c.cfg.QuarantineBucket, Object: objectKey})`.
  - Deletes `QuarantineBucket/objectKey` via `c.internal.RemoveObject(ctx, c.cfg.QuarantineBucket, objectKey, minio.RemoveObjectOptions{})`.
- **Deletion (`DeleteObject`, `CHK1`, `ADM3`)**:
  - Validates `objectKey` and resolves bucket via `resolveBucket(bucket)`.
  - Calls `c.internal.RemoveObject(ctx, bucketName, objectKey, minio.RemoveObjectOptions{})` (maps `NoSuchKey`/`NoSuchBucket` to `ErrObjectNotFound` via `mapMinIOError`, allowing `worker-file-check` cleanup to treat missing objects as idempotent).

## DB Tables & Columns Touched
- None directly; `Provider()` (`"minio"`) and `ContainerName(...)` are persisted by `services/resource/internal/repository/resource_repo.go` into `public.resource_files` (`storage_provider`, `storage_container`, `object_key`, `storage_state`), constrained by `20261125000300` (`byte_size BETWEEN 1 AND 26214400`, `storage_state IN ('quarantine','clean','deleted')`) and `20261125000500`.

## Error Handling
- Pre-flight validations return `ErrInvalidKey`, `ErrInvalidTTL`, or `ErrSizeLimitExceed` before signing or issuing S3 calls.
- `mapMinIOError` inspects `minio.ToErrorResponse(err)` and maps `Code == "NoSuchKey" || Code == "NoSuchBucket"` (or `StatusCode == http.StatusNotFound`) to `ErrObjectNotFound`.
- Wraps SDK transport/server errors with bucket/key context (`fmt.Errorf("minio %s %s/%s: %w", ...)`) without ever logging or embedding `AccessKeyID`, `SecretAccessKey`, or `X-Amz-Signature` query parameters (`SEC8`, `AGENTS.md`).

## Config / Env Vars
Consumes `config.StorageConfig` (`services/pkg/config/config.go`, `infra/.env.example`):
- `STORAGE_PROVIDER=minio`
- `STORAGE_ENDPOINT` (internal endpoint, e.g., `minio:9000`)
- `STORAGE_PUBLIC_ENDPOINT` (optional browser-facing endpoint, e.g., `http://127.0.0.1:9000`)
- `STORAGE_REGION` (default `"us-east-1"`)
- `STORAGE_USE_SSL` (default `false` locally, `true` in production TLS)
- `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY`
- `STORAGE_QUARANTINE_BUCKET` (default `"quarantine"`)
- `STORAGE_CLEAN_BUCKET` (default `"resources"`)
- `UPLOAD_URL_TTL` (default `10m`, max `10m`) / `DOWNLOAD_URL_TTL` (default `5m`, max `5m`).

## Test Notes
- **Unit tests (`minio_test.go`)**:
  - `NewMinIOClient` rejects empty `Endpoint`, empty credentials, empty bucket names, or `QuarantineBucket == CleanBucket`.
  - `PresignUpload` rejects `ttl = 11m` (`ErrInvalidTTL`), `contentLength = 0` or `MaxFileBytes + 1` (`ErrSizeLimitExceed`), and traversal keys (`ErrInvalidKey`); targets `QuarantineBucket` only; does NOT include `Content-Length` in signed `Headers`.
  - `PresignDownload` rejects `ttl = 6m` (`ErrInvalidTTL`), targets `CleanBucket` only, and sets sanitized `response-content-disposition` (`inline; filename="..."` vs `attachment; filename="..."`).
  - When `PublicEndpoint = "http://127.0.0.1:9000"` differs from `Endpoint = "minio:9000"`, presigned URLs contain host `127.0.0.1:9000` with valid SigV4 signature and zero network calls during signing.
- **Integration test (disposable MinIO container in CI)**:
  - `EnsureBuckets` creates private buckets -> `PUT` via `PresignUpload` -> `StatObject` confirms byte size -> `OpenObject` streams bytes -> `PromoteToClean` moves object to `CleanBucket` and deletes quarantine object -> second `PromoteToClean` succeeds idempotently -> `PresignDownload` returns HTTP `200` -> `DeleteObject` removes clean object and subsequent `StatObject` returns `ErrObjectNotFound`.
