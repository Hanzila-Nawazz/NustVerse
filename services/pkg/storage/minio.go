package storage

import (
	"context"
	"errors"
	"io"
	"strings"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"github.com/minio/minio-go/v7/pkg/s3utils"
	"github.com/nustverse/nustverse/services/pkg/config"
)

type MinIOClient struct {
	client            *minio.Client
	quarantine, clean string
}

func NewMinIOClient(cfg config.StorageConfig) (*MinIOClient, error) {
	if s3utils.CheckValidBucketNameStrict(cfg.QuarantineBucket) != nil || s3utils.CheckValidBucketNameStrict(cfg.CleanBucket) != nil || cfg.QuarantineBucket == cfg.CleanBucket || cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" {
		return nil, errors.New("invalid private storage configuration")
	}
	c, err := minio.New(cfg.Endpoint, &minio.Options{Creds: credentials.NewStaticV4(cfg.AccessKeyID, cfg.SecretAccessKey, ""), Secure: cfg.UseSSL, Region: cfg.Region})
	if err != nil {
		return nil, errors.New("invalid storage endpoint")
	}
	return &MinIOClient{client: c, quarantine: cfg.QuarantineBucket, clean: cfg.CleanBucket}, nil
}
func (c *MinIOClient) Provider() string { return "minio" }
func (c *MinIOClient) ContainerName(k BucketKind) string {
	switch k {
	case BucketQuarantine:
		return c.quarantine
	case BucketClean:
		return c.clean
	}
	return ""
}
func (c *MinIOClient) validate(k BucketKind, key string) error {
	if err := ValidateObjectKey(key); err != nil {
		return err
	}
	if c.ContainerName(k) == "" {
		return errors.New("invalid storage bucket kind")
	}
	return nil
}
func safeError(ctx context.Context, err error) error {
	if err == nil {
		return nil
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	switch minio.ToErrorResponse(err).Code {
	case "NoSuchKey", "NoSuchObject":
		return ErrObjectNotFound
	case "AccessDenied", "InvalidAccessKeyId", "SignatureDoesNotMatch":
		return errors.New("storage access denied")
	}
	return errors.New("storage operation failed")
}
func (c *MinIOClient) StatObject(ctx context.Context, k BucketKind, key string) (ObjectStat, error) {
	if err := c.validate(k, key); err != nil {
		return ObjectStat{}, err
	}
	info, err := c.client.StatObject(ctx, c.ContainerName(k), key, minio.StatObjectOptions{})
	if err != nil {
		return ObjectStat{}, safeError(ctx, err)
	}
	if info.Size > MaxFileBytes {
		return ObjectStat{}, ErrSizeLimitExceed
	}
	if info.Size <= 0 || strings.Trim(info.ETag, "\"") == "" {
		return ObjectStat{}, errors.New("invalid storage metadata")
	}
	return ObjectStat{Key: key, SizeBytes: info.Size, ETag: strings.Trim(info.ETag, "\""), ContentType: info.ContentType}, nil
}
func (c *MinIOClient) OpenObject(ctx context.Context, k BucketKind, key string) (io.ReadCloser, ObjectStat, error) {
	stat, err := c.StatObject(ctx, k, key)
	if err != nil {
		return nil, ObjectStat{}, err
	}
	opts := minio.GetObjectOptions{}
	if err = opts.SetMatchETag(stat.ETag); err != nil {
		return nil, ObjectStat{}, errors.New("invalid storage metadata")
	}
	object, err := c.client.GetObject(ctx, c.ContainerName(k), key, opts)
	if err != nil {
		return nil, ObjectStat{}, safeError(ctx, err)
	}
	if _, err = object.Stat(); err != nil {
		_ = object.Close()
		return nil, ObjectStat{}, safeError(ctx, err)
	}
	return &safeReader{ctx: ctx, r: object}, stat, nil
}

type safeReader struct {
	ctx context.Context
	r   io.ReadCloser
}

func (r *safeReader) Read(b []byte) (int, error) {
	n, err := r.r.Read(b)
	if err != nil && !errors.Is(err, io.EOF) {
		err = safeError(r.ctx, err)
	}
	return n, err
}
func (r *safeReader) Close() error { return safeError(r.ctx, r.r.Close()) }
func (c *MinIOClient) DeleteObject(ctx context.Context, k BucketKind, key string) error {
	if err := c.validate(k, key); err != nil {
		return err
	}
	err := safeError(ctx, c.client.RemoveObject(ctx, c.ContainerName(k), key, minio.RemoveObjectOptions{}))
	if errors.Is(err, ErrObjectNotFound) {
		return nil
	}
	return err
}
func (c *MinIOClient) PromoteToClean(ctx context.Context, key string) error {
	source, err := c.StatObject(ctx, BucketQuarantine, key)
	if errors.Is(err, ErrObjectNotFound) {
		_, err = c.StatObject(ctx, BucketClean, key)
		return err
	}
	if err != nil {
		return err
	}
	target, err := c.StatObject(ctx, BucketClean, key)
	if err == nil {
		if target.SizeBytes != source.SizeBytes || target.ETag != source.ETag {
			return errors.New("clean object differs from quarantine")
		}
		return c.DeleteObject(ctx, BucketQuarantine, key)
	}
	if !errors.Is(err, ErrObjectNotFound) {
		return err
	}
	_, err = c.client.CopyObject(ctx, minio.CopyDestOptions{Bucket: c.clean, Object: key}, minio.CopySrcOptions{Bucket: c.quarantine, Object: key, MatchETag: source.ETag})
	if err != nil {
		return safeError(ctx, err)
	}
	target, err = c.StatObject(ctx, BucketClean, key)
	if err != nil {
		return err
	}
	if target.SizeBytes != source.SizeBytes || target.ETag != source.ETag {
		return errors.New("clean object verification failed")
	}
	return c.DeleteObject(ctx, BucketQuarantine, key)
}
