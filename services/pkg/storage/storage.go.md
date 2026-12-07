# `services/pkg/storage/storage.go`

## Exports
Import context, io, errors, config. Storage metadata remains provider-neutral. No presigning/auth routing.

```go
package storage
type BucketKind string
const (BucketQuarantine BucketKind = "quarantine"; BucketClean BucketKind = "clean")
const MaxFileBytes int64 = 26214400
type ObjectStat struct {Key string; SizeBytes int64; ETag string; ContentType string}
type Client interface {
 Provider() string
 ContainerName(BucketKind) string
 StatObject(context.Context, BucketKind, string) (ObjectStat,error)
 OpenObject(context.Context, BucketKind, string) (io.ReadCloser,ObjectStat,error)
 PromoteToClean(context.Context,string) error
 DeleteObject(context.Context,BucketKind,string) error
}
var ErrObjectNotFound = errors.New("storage object not found")
var ErrInvalidKey = errors.New("invalid storage key")
var ErrSizeLimitExceed = errors.New("storage size exceeds limit")
var ErrUnsupportedProvider = errors.New("unsupported storage provider")
func NewClient(context.Context,config.StorageConfig) (Client,error)
func ValidateObjectKey(string) error
```

MinIO implementation only. Validate keys against traversal/control chars/absolute paths; different private
quarantine/clean containers mandatory. OpenObject bounded by caller; caller must close. Promotion copies to
private clean and is idempotent; preserve private clean on transient DB failure, remove quarantine only after
copy durability. Only genuine missing maps ErrObjectNotFound; network/permission failure stays retryable.
No credentials or URLs in errors. Tests: key validation, provider/buckets, missing vs outage, idempotent
promotion/deletion and clean-copy preservation; HTTP signed URLs belong exclusively to frontend lib/minio.
