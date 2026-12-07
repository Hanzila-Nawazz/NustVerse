package storage

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/nustverse/nustverse/services/pkg/config"
)

func TestKeyValidation(t *testing.T) {
	for _, key := range []string{"", "/root", "../file", "a/../file", "a/./b", "a//b", "a\\b", "a\x00b", "a%2fb", "C:/file", "x?secret", "x#fragment"} {
		if !errors.Is(ValidateObjectKey(key), ErrInvalidKey) {
			t.Errorf("accepted %q", key)
		}
	}
	for _, key := range []string{"resource/revision/file.pdf", "synthetic-file", "unicode/講義.pdf"} {
		if err := ValidateObjectKey(key); err != nil {
			t.Fatal(err)
		}
	}
}
func TestProviderAndBuckets(t *testing.T) {
	if _, err := NewClient(context.Background(), config.StorageConfig{Provider: "azure"}); !errors.Is(err, ErrUnsupportedProvider) {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := NewClient(ctx, config.StorageConfig{Provider: "minio"}); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if _, err := NewMinIOClient(config.StorageConfig{QuarantineBucket: "same", CleanBucket: "same"}); err == nil {
		t.Fatal("shared bucket accepted")
	}
}

func TestMinIOFactoryAndCancellation(t *testing.T) {
	cfg := config.StorageConfig{Provider: "minio", Endpoint: "127.0.0.1:1", AccessKeyID: "synthetic-access", SecretAccessKey: "synthetic-secret", Region: "us-east-1", QuarantineBucket: "quarantine", CleanBucket: "resources"}
	client, err := NewClient(context.Background(), cfg)
	if err != nil || client.Provider() != "minio" {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err = client.StatObject(ctx, BucketClean, "file.pdf"); err == nil || errors.Is(err, ErrObjectNotFound) || strings.Contains(err.Error(), "synthetic") {
		t.Fatal("outage classified incorrectly", err)
	}
	cfg.Endpoint = "https://invalid"
	if _, err = NewMinIOClient(cfg); err == nil {
		t.Fatal("URL endpoint accepted")
	}
}
