package config

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"
)

func base(t *testing.T, service string) {
	t.Helper()
	keys := []string{"APP_ENV", "LOG_LEVEL", "HOST", "PORT", "SHUTDOWN_TIMEOUT", "DATABASE_URL", "DB_REQUIRE_TLS", "DB_MAX_CONNS", "DB_MIN_CONNS", "DB_STATEMENT_TIMEOUT", "NATS_URL", "NATS_STREAM_NAME", "NATS_SUBJECT_PREFIX", "NATS_CONNECT_TIMEOUT", "OUTBOX_POLL_INTERVAL", "OUTBOX_BATCH_SIZE", "STORAGE_PROVIDER", "STORAGE_ENDPOINT", "STORAGE_REGION", "STORAGE_USE_SSL", "STORAGE_ACCESS_KEY", "STORAGE_SECRET_KEY", "STORAGE_QUARANTINE_BUCKET", "STORAGE_CLEAN_BUCKET", "CLAMAV_ADDR", "CLAMAV_DIAL_TIMEOUT", "CLAMAV_SCAN_TIMEOUT", "CLAMAV_CHUNK_SIZE", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_USE_TLS", "SMTP_FROM_ADDR", "SMTP_FROM_NAME"}
	for _, k := range keys {
		v, ok := os.LookupEnv(k)
		_ = os.Unsetenv(k)
		t.Cleanup(func() {
			if ok {
				_ = os.Setenv(k, v)
			} else {
				_ = os.Unsetenv(k)
			}
		})
	}
	t.Setenv("DATABASE_URL", "postgresql://worker:synthetic@127.0.0.1/test?sslmode=disable")
	t.Setenv("NATS_URL", "nats://127.0.0.1:4222")
	if service == "file-check-worker" {
		t.Setenv("STORAGE_ENDPOINT", "127.0.0.1:9000")
		t.Setenv("STORAGE_ACCESS_KEY", "synthetic-access")
		t.Setenv("STORAGE_SECRET_KEY", "synthetic-secret")
		t.Setenv("CLAMAV_ADDR", "127.0.0.1:3310")
	} else {
		t.Setenv("SMTP_HOST", "127.0.0.1")
		t.Setenv("SMTP_FROM_ADDR", "noreply@example.test")
	}
}
func TestLoadDefaultsAndIsolation(t *testing.T) {
	for _, svc := range []string{"file-check-worker", "notification-worker"} {
		t.Run(svc, func(t *testing.T) {
			base(t, svc)
			if svc == "file-check-worker" {
				t.Setenv("SMTP_PORT", "bad")
			} else {
				t.Setenv("CLAMAV_CHUNK_SIZE", "bad")
				t.Setenv("STORAGE_USE_SSL", "bad")
			}
			c, err := Load(svc)
			if err != nil {
				t.Fatal(err)
			}
			if c.Database.MaxConns != 4 || c.Database.StatementTimeout != 5*time.Second || c.NATS.OutboxBatchSize != 50 || c.Server.Addr() != "0.0.0.0:8080" {
				t.Fatalf("bad defaults: %v", c.Redacted())
			}
			if svc == "notification-worker" && c.SMTP.Port != 1025 {
				t.Fatal(c.SMTP.Port)
			}
		})
	}
}
func TestInvalidFields(t *testing.T) {
	cases := map[string]string{"APP_ENV": "other", "LOG_LEVEL": "trace", "PORT": "65536", "HOST": "", "SHUTDOWN_TIMEOUT": "0s", "DATABASE_URL": "invalid", "DB_REQUIRE_TLS": "invalid", "DB_MAX_CONNS": "2147483648", "DB_MIN_CONNS": "5", "DB_STATEMENT_TIMEOUT": "-1s", "NATS_URL": "http://127.0.0.1", "NATS_STREAM_NAME": "bad/name", "NATS_SUBJECT_PREFIX": "a.*", "NATS_CONNECT_TIMEOUT": "bad", "OUTBOX_POLL_INTERVAL": "0s", "OUTBOX_BATCH_SIZE": "501", "STORAGE_PROVIDER": "azure", "STORAGE_ENDPOINT": "http://127.0.0.1", "STORAGE_ACCESS_KEY": "", "STORAGE_SECRET_KEY": "", "STORAGE_QUARANTINE_BUCKET": "resources", "STORAGE_CLEAN_BUCKET": "BAD", "STORAGE_USE_SSL": "bad", "CLAMAV_ADDR": "localhost", "CLAMAV_DIAL_TIMEOUT": "0s", "CLAMAV_SCAN_TIMEOUT": "-1s", "CLAMAV_CHUNK_SIZE": "4095"}
	for k, v := range cases {
		t.Run(k, func(t *testing.T) {
			base(t, "file-check-worker")
			t.Setenv(k, v)
			_, err := Load("file-check-worker")
			if err == nil || !strings.Contains(err.Error(), strings.Split(k, "_")[0]) {
				t.Fatalf("expected safe field error for %s: %v", k, err)
			}
		})
	}
	for k, v := range map[string]string{"SMTP_HOST": "", "SMTP_PORT": "0", "SMTP_FROM_ADDR": "invalid", "SMTP_FROM_NAME": "line\nbreak", "SMTP_USER": "unpaired", "SMTP_USE_TLS": "bad"} {
		t.Run(k, func(t *testing.T) {
			base(t, "notification-worker")
			t.Setenv(k, v)
			if _, err := Load("notification-worker"); err == nil {
				t.Fatal("accepted invalid SMTP")
			}
		})
	}
}
func TestTLSAndRedaction(t *testing.T) {
	base(t, "notification-worker")
	t.Setenv("APP_ENV", "production")
	t.Setenv("DATABASE_URL", "postgresql://worker:synthetic@localhost/test?sslmode=verify-full")
	t.Setenv("NATS_URL", "tls://localhost:4222")
	c, err := Load("notification-worker")
	if err != nil {
		t.Fatal(err)
	}
	if !c.Database.RequireTLS || !c.SMTP.UseTLS || c.SMTP.Port != 587 {
		t.Fatal("TLS defaults")
	}
	data, _ := json.Marshal(c.Redacted())
	if strings.Contains(string(data), "synthetic") || strings.Contains(string(data), "localhost") {
		t.Fatal("secret leaked")
	}
	for _, k := range []string{"DB_REQUIRE_TLS", "SMTP_USE_TLS"} {
		t.Setenv(k, "false")
		if _, err := Load("notification-worker"); err == nil {
			t.Fatal("accepted insecure production")
		}
		t.Setenv(k, "true")
	}
	t.Setenv("DATABASE_URL", "postgresql://worker:synthetic@localhost/test?sslmode=require")
	_, err = Load("notification-worker")
	if err == nil || strings.Contains(err.Error(), "synthetic") {
		t.Fatal("unsafe TLS error")
	}
	if _, err = Load("unknown"); err == nil {
		t.Fatal("accepted unknown service")
	}
}

func TestScannerTLSAndOverrides(t *testing.T) {
	base(t, "file-check-worker")
	t.Setenv("APP_ENV", "staging")
	t.Setenv("DATABASE_URL", "postgres://scanner@localhost/test?sslmode=verify-full")
	t.Setenv("NATS_URL", "tls://localhost:4222")
	t.Setenv("DB_MAX_CONNS", "8")
	t.Setenv("DB_MIN_CONNS", "2")
	t.Setenv("NATS_SUBJECT_PREFIX", "jobs.")
	t.Setenv("LOG_LEVEL", "debug")
	c, err := Load("file-check-worker")
	if err != nil {
		t.Fatal(err)
	}
	if !c.Storage.UseSSL || c.Database.MaxConns != 8 || c.Database.MinConns != 2 || c.NATS.SubjectPrefix != "jobs" {
		t.Fatal("overrides")
	}
	t.Setenv("STORAGE_USE_SSL", "false")
	if _, err = Load("file-check-worker"); err == nil {
		t.Fatal("insecure staging storage")
	}
}
