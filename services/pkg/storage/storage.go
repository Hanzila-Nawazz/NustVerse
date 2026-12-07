// Package storage keeps private object storage separate from relational metadata.
package storage

import (
	"context"
	"errors"
	"io"
	"strings"
	"unicode"

	"github.com/nustverse/nustverse/services/pkg/config"
)

type BucketKind string

const (
	BucketQuarantine BucketKind = "quarantine"
	BucketClean      BucketKind = "clean"
)
const MaxFileBytes int64 = 26214400

type ObjectStat struct {
	Key               string
	SizeBytes         int64
	ETag, ContentType string
}
type Client interface {
	Provider() string
	ContainerName(BucketKind) string
	StatObject(context.Context, BucketKind, string) (ObjectStat, error)
	OpenObject(context.Context, BucketKind, string) (io.ReadCloser, ObjectStat, error)
	PromoteToClean(context.Context, string) error
	DeleteObject(context.Context, BucketKind, string) error
}

var ErrObjectNotFound = errors.New("storage object not found")
var ErrInvalidKey = errors.New("invalid storage key")
var ErrSizeLimitExceed = errors.New("storage size exceeds limit")
var ErrUnsupportedProvider = errors.New("unsupported storage provider")

func NewClient(ctx context.Context, cfg config.StorageConfig) (Client, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if cfg.Provider != "minio" {
		return nil, ErrUnsupportedProvider
	}
	return NewMinIOClient(cfg)
}
func ValidateObjectKey(key string) error {
	if key == "" || len(key) > 1024 || strings.HasPrefix(key, "/") || strings.ContainsAny(key, "\\:%?#") || strings.ContainsFunc(key, unicode.IsControl) {
		return ErrInvalidKey
	}
	for _, segment := range strings.Split(key, "/") {
		if segment == "" || segment == "." || segment == ".." {
			return ErrInvalidKey
		}
	}
	return nil
}
