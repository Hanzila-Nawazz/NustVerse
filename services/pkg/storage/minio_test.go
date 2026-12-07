package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/nustverse/nustverse/services/pkg/config"
)

type s3Fixture struct {
	mu                                        sync.Mutex
	objects                                   map[string]string
	deny, copyFails, deleteFails, corruptCopy bool
	deletes                                   int
}

func (s *s3Fixture) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := r.URL.Path
	w.Header().Set("Content-Type", "application/xml")
	fail := func(code string, status int) {
		w.WriteHeader(status)
		_, _ = fmt.Fprintf(w, "<Error><Code>%s</Code><Message>synthetic-secret</Message></Error>", code)
	}
	if s.deny {
		fail("AccessDenied", 403)
		return
	}
	switch r.Method {
	case "HEAD", "GET":
		data, ok := s.objects[key]
		if !ok {
			w.Header().Set("X-Minio-Error-Code", "NoSuchKey")
			fail("NoSuchKey", 404)
			return
		}
		w.Header().Set("ETag", `"synthetic-etag"`)
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Last-Modified", "Mon, 02 Jan 2006 15:04:05 GMT")
		w.Header().Set("Content-Length", fmt.Sprint(len(data)))
		if r.Method == "GET" {
			_, _ = io.WriteString(w, data)
		}
	case "PUT":
		if s.copyFails {
			fail("AccessDenied", 403)
			return
		}
		source := r.Header.Get("X-Amz-Copy-Source")
		data, ok := s.objects["/"+strings.TrimPrefix(source, "/")]
		if !ok {
			fail("NoSuchKey", 404)
			return
		}
		if s.corruptCopy {
			data += "corrupt"
		}
		s.objects[key] = data
		_, _ = io.WriteString(w, `<CopyObjectResult><LastModified>2006-01-02T15:04:05Z</LastModified><ETag>"synthetic-etag"</ETag></CopyObjectResult>`)
	case "DELETE":
		if s.deleteFails {
			fail("AccessDenied", 403)
			return
		}
		s.deletes++
		delete(s.objects, key)
		w.WriteHeader(204)
	default:
		fail("InvalidRequest", 400)
	}
}
func minioFixture(t *testing.T) (*MinIOClient, *s3Fixture) {
	t.Helper()
	f := &s3Fixture{objects: map[string]string{"/quarantine/file.pdf": "synthetic-pdf"}}
	server := httptest.NewServer(f)
	t.Cleanup(server.Close)
	c, err := NewMinIOClient(config.StorageConfig{Endpoint: strings.TrimPrefix(server.URL, "http://"), AccessKeyID: "synthetic-access", SecretAccessKey: "synthetic-secret", Region: "us-east-1", QuarantineBucket: "quarantine", CleanBucket: "resources"})
	if err != nil {
		t.Fatal(err)
	}
	return c, f
}
func TestMinIOReadPromotionAndRetry(t *testing.T) {
	c, f := minioFixture(t)
	ctx := context.Background()
	if c.Provider() != "minio" || c.ContainerName(BucketClean) != "resources" || c.ContainerName("bad") != "" {
		t.Fatal("provider contract")
	}
	reader, stat, err := c.OpenObject(ctx, BucketQuarantine, "file.pdf")
	if err != nil {
		t.Fatal(err)
	}
	data, err := io.ReadAll(reader)
	if err != nil || string(data) != "synthetic-pdf" || stat.SizeBytes != 13 {
		t.Fatalf("read: %q %v %+v", data, err, stat)
	}
	if err = reader.Close(); err != nil {
		t.Fatal(err)
	}
	if err = c.PromoteToClean(ctx, "file.pdf"); err != nil {
		t.Fatal(err)
	}
	if _, ok := f.objects["/resources/file.pdf"]; !ok {
		t.Fatal("clean missing")
	}
	if _, ok := f.objects["/quarantine/file.pdf"]; ok {
		t.Fatal("quarantine remains")
	}
	if err = c.PromoteToClean(ctx, "file.pdf"); err != nil {
		t.Fatal("retry", err)
	}
	if err = c.DeleteObject(ctx, BucketQuarantine, "missing.pdf"); err != nil {
		t.Fatal(err)
	}
}
func TestMinIOFailuresPreserveCopies(t *testing.T) {
	for _, scenario := range []string{"copy", "delete", "corrupt", "mismatch", "denied"} {
		t.Run(scenario, func(t *testing.T) {
			c, f := minioFixture(t)
			switch scenario {
			case "copy":
				f.copyFails = true
			case "delete":
				f.deleteFails = true
			case "corrupt":
				f.corruptCopy = true
			case "mismatch":
				f.objects["/resources/file.pdf"] = "different"
			case "denied":
				f.deny = true
			}
			err := c.PromoteToClean(context.Background(), "file.pdf")
			if err == nil || strings.Contains(err.Error(), "synthetic-secret") {
				t.Fatal(err)
			}
			if _, ok := f.objects["/quarantine/file.pdf"]; !ok {
				t.Fatal("source lost on failure")
			}
			if scenario == "delete" {
				if _, ok := f.objects["/resources/file.pdf"]; !ok {
					t.Fatal("clean lost")
				}
			}
		})
	}
}
func TestMinIOMissingAndPermissions(t *testing.T) {
	c, f := minioFixture(t)
	ctx := context.Background()
	if _, err := c.StatObject(ctx, BucketClean, "absent"); !errors.Is(err, ErrObjectNotFound) {
		t.Fatal(err)
	}
	if _, _, err := c.OpenObject(ctx, BucketClean, "absent"); !errors.Is(err, ErrObjectNotFound) {
		t.Fatal(err)
	}
	if err := c.PromoteToClean(ctx, "absent"); !errors.Is(err, ErrObjectNotFound) {
		t.Fatal(err)
	}
	f.deny = true
	if _, err := c.StatObject(ctx, BucketClean, "file.pdf"); err == nil || errors.Is(err, ErrObjectNotFound) || strings.Contains(err.Error(), "synthetic") {
		t.Fatal(err)
	}
	if err := c.DeleteObject(ctx, "bad", "file.pdf"); err == nil {
		t.Fatal("invalid bucket")
	}
	if _, err := c.StatObject(ctx, BucketClean, "../file"); !errors.Is(err, ErrInvalidKey) {
		t.Fatal(err)
	}
}
func TestMinIOSizeAndLazyError(t *testing.T) {
	for _, mode := range []string{"oversize", "empty_etag", "lazy"} {
		t.Run(mode, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("ETag", `"synthetic-etag"`)
				w.Header().Set("Content-Length", "1")
				if mode == "oversize" {
					w.Header().Set("Content-Length", fmt.Sprint(MaxFileBytes+1))
				}
				if mode == "empty_etag" {
					w.Header().Del("ETag")
				}
				if r.Method == "GET" {
					w.WriteHeader(403)
					_, _ = io.WriteString(w, `<Error><Code>AccessDenied</Code></Error>`)
				}
			}))
			defer server.Close()
			c, err := NewMinIOClient(config.StorageConfig{Endpoint: strings.TrimPrefix(server.URL, "http://"), Region: "us-east-1", AccessKeyID: "synthetic", SecretAccessKey: "synthetic", QuarantineBucket: "quarantine", CleanBucket: "resources"})
			if err != nil {
				t.Fatal(err)
			}
			reader, _, err := c.OpenObject(context.Background(), BucketQuarantine, "file.pdf")
			if mode == "lazy" && err == nil {
				_, err = io.ReadAll(reader)
				_ = reader.Close()
			}
			if err == nil {
				t.Fatal("accepted bad object")
			}
		})
	}
}
