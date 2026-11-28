# `services/pkg/storage/azureblob.go`

## Purpose
Implements the `storage.Client` interface (`services/pkg/storage/storage.go`) using the Azure Storage Blob Go SDK (`github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`) for AKS UAE North cloud deployments (`PROJECT_CONTEXT.md`, `UPL2`, `UPL4`, `CHK7`, `RES2`, `RES3`, `SEC5`, `SEC8`, `REL3`, `AGENTS.md`). Issues short-lived Blob SAS URLs for direct browser `PUT` uploads to private quarantine containers and `GET` downloads/previews from private clean containers, streams quarantine objects for verification, and performs idempotent server-side copy + delete promotion after ClamAV and signature checks pass.

**Architectural & Contradiction Reconciliation**:
- **Canonical provider identifier (`"azure_blob"`)**: Matches `storage.NewClient` (`services/pkg/storage/storage.go`), `infra/.env.example`, and `infra/k8s/keda-and-hpa.yml` (superseding `"azureblob"` in early drafts).
- **Consistent `ObjectNotFound` mapping (`storage.go.md`)**: Normalizes Azure `BlobNotFound` and `ContainerNotFound` errors to `storage.ErrObjectNotFound` across `StatObject`, `OpenObject`, and `DeleteObject`, while making `PromoteToClean` explicitly idempotent if the quarantine blob was already removed after copying to clean storage.
- **Browser-safe upload headers & internal copy endpoint**: `PresignUpload` returns `x-ms-blob-type: BlockBlob` (plus `Content-Type` when non-empty) without requiring browsers to send restricted `Content-Length` headers, and `PromoteToClean` signs its internal source SAS using `internalBaseURL` (reachable by Azure Storage / Azurite server-side `StartCopyFromURL`) rather than `publicBaseURL`.

## Imports
- `context`
- `errors`
- `fmt`
- `io`
- `net/http`
- `net/url`
- `strings`
- `time`
- `github.com/Azure/azure-sdk-for-go/sdk/azcore`
- `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob`
- `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/blob`
- `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/bloberror`
- `github.com/Azure/azure-sdk-for-go/sdk/storage/azblob/sas`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package storage

type AzureBlobClient struct {
	client          *azblob.Client
	cred            *azblob.SharedKeyCredential
	internalBaseURL string
	publicBaseURL   string
	cfg             config.StorageConfig
}

func NewAzureBlobClient(ctx context.Context, cfg config.StorageConfig) (*AzureBlobClient, error)
func (c *AzureBlobClient) Provider() string
func (c *AzureBlobClient) ContainerName(bucket BucketKind) string
func (c *AzureBlobClient) PresignUpload(ctx context.Context, objectKey string, contentLength int64, contentType string, ttl time.Duration) (PresignedPut, error)
func (c *AzureBlobClient) PresignDownload(ctx context.Context, objectKey string, filename string, inline bool, ttl time.Duration) (PresignedGet, error)
func (c *AzureBlobClient) StatObject(ctx context.Context, bucket BucketKind, objectKey string) (ObjectStat, error)
func (c *AzureBlobClient) OpenObject(ctx context.Context, bucket BucketKind, objectKey string) (io.ReadCloser, ObjectStat, error)
func (c *AzureBlobClient) PromoteToClean(ctx context.Context, objectKey string) error
func (c *AzureBlobClient) DeleteObject(ctx context.Context, bucket BucketKind, objectKey string) error
```

Internal helpers:
```go
func normalizeAzureServiceURL(endpoint, accountName string, useSSL bool) (string, error)
func escapeBlobPath(objectKey string) string
func (c *AzureBlobClient) resolveContainer(bucket BucketKind) (string, error)
func (c *AzureBlobClient) blockBlobClient(container, objectKey string) (*blockblob.Client, error)
func (c *AzureBlobClient) buildBlobSASURL(baseURL, container, objectKey string, values sas.BlobSignatureValues) (string, error)
func mapAzureError(err error) error
```

## Connections to Other Files
- Implements `storage.Client` defined in `services/pkg/storage/storage.go` and instantiated by `storage.NewClient` when `STORAGE_PROVIDER=azure_blob`.
- Mirrors `services/pkg/storage/minio.go` so business modules never import Azure or MinIO SDKs (`AGENTS.md`).
- Configured via `config.StorageConfig` from `services/pkg/config/config.go` (`AccessKeyID` = Azure storage account name, `SecretAccessKey` = base64 account key, `Endpoint` = `https://<account>.blob.core.windows.net` or Azurite URL `http://azurite:10000/<account>`).
- Consumed via `storage.Client` by:
  - `services/resource/internal/service/upload_service.go` (`PresignUpload` to `BucketQuarantine`, `StatObject`, `DeleteObject`)
  - `services/resource/internal/service/resource_service.go` (`PresignDownload` from `BucketClean`)
  - `services/moderation-search/internal/service/moderation_service.go` (`DeleteObject` for permanent admin deletion, `ADM3`)
  - `services/worker-file-check/internal/consumer/job_runner.go` (`OpenObject` from `BucketQuarantine`, `PromoteToClean`, `DeleteObject`).
- Used in AKS UAE North deployments configured by `infra/k8s/keda-and-hpa.yml` and `infra/.env.example`.

## Endpoints / Logic Owned
*(Shared storage implementation — exposes no HTTP routes directly.)*

- **Client Construction (`NewAzureBlobClient`)**:
  - Validates `cfg.AccessKeyID` (account name), `cfg.SecretAccessKey` (account key), `cfg.QuarantineBucket != ""`, `cfg.CleanBucket != ""`, and `cfg.QuarantineBucket != cfg.CleanBucket`.
  - Normalizes `internalBaseURL`: uses `cfg.Endpoint` (prepending `https://` or `http://` per `cfg.UseSSL` if scheme omitted, trimming trailing `/`), or defaults to `fmt.Sprintf("https://%s.blob.core.windows.net", cfg.AccessKeyID)` when empty.
  - Resolves `publicBaseURL`: uses `cfg.PublicEndpoint` if non-empty (e.g., `http://127.0.0.1:10000/<account>` for host-browser Azurite testing), else `internalBaseURL`.
  - Builds `azblob.NewSharedKeyCredential(cfg.AccessKeyID, cfg.SecretAccessKey)` and `azblob.NewClientWithSharedKeyCredential(internalBaseURL, cred, nil)`.
- **Metadata & Container Mapping (`Provider`, `ContainerName`)**:
  - `Provider()` returns `"azure_blob"`.
  - `ContainerName(bucket)` maps `BucketQuarantine` -> `c.cfg.QuarantineBucket`, `BucketClean` -> `c.cfg.CleanBucket`, returning `""` for unknown values.
- **Upload SAS Generation (`PresignUpload`, `UPL2`, `UPL4`, `SEC5`)**:
  - Calls `ValidateObjectKey(objectKey)`.
  - Enforces `0 < ttl && ttl <= MaxUploadTTL` (`10m`) -> `ErrInvalidTTL`, and `1 <= contentLength && contentLength <= MaxFileBytes` (`26,214,400`) -> `ErrSizeLimitExceed`.
  - Signs `sas.BlobSignatureValues` (`Protocol: sas.ProtocolHTTPS` when `c.cfg.UseSSL`, else `sas.ProtocolHTTPSandHTTP`; `ContainerName: c.cfg.QuarantineBucket`; `BlobName: objectKey`; `Permissions: (&sas.BlobPermissions{Create: true, Write: true}).String()`; `StartTime: now.Add(-1 * time.Minute)`; `ExpiryTime: now.Add(ttl)`).
  - Builds `URL` against `c.publicBaseURL` (`<publicBaseURL>/<container>/<escaped-objectKey>?<sas>`).
  - Returns `PresignedPut{URL, Method: http.MethodPut, Headers: headers, ExpiresAt: expiry}` where `headers` contains `"x-ms-blob-type": "BlockBlob"` and `"Content-Type": contentType` (only when `strings.TrimSpace(contentType) != ""`).
- **Download / Preview SAS Generation (`PresignDownload`, `RES2`, `RES3`, `CHK7`, `SEC5`)**:
  - Calls `ValidateObjectKey(objectKey)`.
  - Enforces `0 < ttl && ttl <= MaxDownloadTTL` (`5m`) -> `ErrInvalidTTL`.
  - Sets `disposition := "attachment"` (or `"inline"` when `inline == true` for `pdf`/`jpg`/`png` enforced by `ResourceService`), formatting `rscd` as `fmt.Sprintf("%s; filename=%q", disposition, SanitizeFilename(filename))`.
  - Signs read-only `sas.BlobSignatureValues` (`Read: true`, `ContainerName: c.cfg.CleanBucket`, `ContentDisposition: ...`) against `c.publicBaseURL` and `c.cfg.CleanBucket` exclusively (never `BucketQuarantine`).
  - Returns `PresignedGet{URL, ExpiresAt: expiry}`.
- **Inspection & Streaming (`StatObject`, `OpenObject`)**:
  - Validates `objectKey` and resolves container via `resolveContainer(bucket)`.
  - `StatObject`: invokes `blobClient.GetProperties(ctx, nil)`, returning `ObjectStat{Key: objectKey, SizeBytes: ..., ETag: ..., ContentType: ...}`.
  - `OpenObject`: invokes `blobClient.DownloadStream(ctx, nil)`, extracts `ObjectStat`, wraps `resp.NewRetryReader(ctx, &azblob.RetryReaderOptions{MaxRetries: 3})`, and returns `(reader, stat, nil)`.
- **Quarantine-to-Clean Promotion (`PromoteToClean`, `CHK7`)**:
  - Validates `objectKey`.
  - Checks `StatObject(ctx, BucketQuarantine, objectKey)`:
    - If `errors.Is(err, ErrObjectNotFound)`, checks `StatObject(ctx, BucketClean, objectKey)` — if present, returns `nil` (idempotent retry after crash between copy and quarantine delete); otherwise returns `ErrObjectNotFound`.
  - Signs a `2 * time.Minute` internal read-only SAS URL (`Read: true`) for `QuarantineBucket/objectKey` using `c.internalBaseURL` and calls `destBlob.StartCopyFromURL(ctx, srcSASURL, nil)`.
  - If `*copyResp.CopyStatus == blob.CopyStatusTypePending`, polls `destBlob.GetProperties` with bounded backoff (`100ms`..`1s`) until `blob.CopyStatusTypeSuccess` (failing on `failed`, `aborted`, or `ctx.Done()`).
  - Deletes `QuarantineBucket/objectKey` via `srcBlob.Delete(ctx, nil)`, ignoring `BlobNotFound` as already deleted.
- **Deletion (`DeleteObject`)**:
  - Validates `objectKey`, resolves container, and invokes `blobClient.Delete(ctx, nil)`.

## DB Tables & Columns Touched
- None directly; `Provider()` (`"azure_blob"`) and `ContainerName(...)` values are persisted by `services/resource/internal/repository/resource_repo.go` into `public.resource_files` (`storage_provider`, `storage_container`, `object_key`, `storage_state`), constrained by `20261125000300` (`byte_size BETWEEN 1 AND 26214400`) and `20261125000500`.

## Error Handling
- Pre-flight guards return `ErrInvalidKey`, `ErrInvalidTTL`, or `ErrSizeLimitExceed` before signing or performing network calls.
- Maps `bloberror.HasCode(err, bloberror.BlobNotFound, bloberror.ContainerNotFound)` to `ErrObjectNotFound`.
- Wraps `*azcore.ResponseError` with `errCode` and `statusCode` context while never exposing account keys (`SecretAccessKey`) or signed SAS query parameters in error strings or logs (`SEC8`).

## Config / Env Vars
- Consumes `config.StorageConfig` (`services/pkg/config/config.go`, `infra/.env.example`):
  - `STORAGE_PROVIDER=azure_blob`
  - `STORAGE_ENDPOINT` (optional when using standard `https://<account>.blob.core.windows.net`; required for Azurite)
  - `STORAGE_PUBLIC_ENDPOINT` (optional browser-facing base URL override)
  - `STORAGE_USE_SSL` (default `true` for Azure Blob, `false` for local Azurite)
  - `STORAGE_ACCESS_KEY` (Azure storage account name; `config.go` may fall back to `AZURE_STORAGE_ACCOUNT`)
  - `STORAGE_SECRET_KEY` (Azure storage account key; `config.go` may fall back to `AZURE_STORAGE_KEY`)
  - `STORAGE_QUARANTINE_BUCKET` (private quarantine container, e.g., `"quarantine"`)
  - `STORAGE_CLEAN_BUCKET` (private clean container, e.g., `"resources"`).

## Test Notes
- Unit tests (`azureblob_test.go`):
  - `PresignUpload` generates `sp=cw` (never `r`, `d`, or `l`), `sr=b`, `se <= now + 10m`, `spr=https` when `UseSSL=true`, escaped object path, and `Headers["x-ms-blob-type"] == "BlockBlob"`.
  - `PresignDownload` targets `CleanBucket`, sets `sp=r` only, `se <= now + 5m`, and sets `rscd` (`inline; filename="..."` vs `attachment; filename="..."`) with sanitized filename.
  - Rejects `ttl > 10m` on upload, `ttl > 5m` on download, `contentLength > 26214400`, traversal keys, and `QuarantineBucket == CleanBucket`.
  - Error wrapper tests confirm `SecretAccessKey` and SAS `sig=` never appear in returned errors.
- Integration test (optional Azurite container in CI):
  - `PUT` via presigned SAS -> `StatObject` -> `PromoteToClean` (and idempotent second `PromoteToClean`) -> `PresignDownload` HTTP `200` -> `DeleteObject` -> subsequent `StatObject` returns `ErrObjectNotFound`.
