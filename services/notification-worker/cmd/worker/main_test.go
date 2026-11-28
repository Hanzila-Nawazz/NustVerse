package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/nustverse/nustverse/services/pkg/telemetry"
)

func validConfig(t *testing.T) {
	t.Helper()
	for k, v := range map[string]string{"APP_ENV": "local", "DATABASE_URL": "postgresql://synthetic@127.0.0.1:1/nustverse_workers_test?sslmode=disable", "DB_REQUIRE_TLS": "false", "NATS_URL": "nats://127.0.0.1:1", "STORAGE_ENDPOINT": "127.0.0.1:1", "STORAGE_ACCESS_KEY": "synthetic-test-only", "STORAGE_SECRET_KEY": "synthetic-test-only", "CLAMAV_ADDR": "127.0.0.1:1", "SMTP_HOST": "127.0.0.1", "SMTP_FROM_ADDR": "sender@example.test", "SMTP_PORT": "1025", "SMTP_USE_TLS": "false"} {
		t.Setenv(k, v)
	}
}
func TestConfigAndDependencyFailure(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	if run(context.Background()) == nil {
		t.Fatal("missing config accepted")
	}
	validConfig(t)
	if run(context.Background()) == nil {
		t.Fatal("unavailable database accepted")
	}
	for _, kv := range [][2]string{{"WORKER_CONCURRENCY", "0"}, {"WORKER_CONCURRENCY", "bad"}, {"DIGEST_HOUR_LOCAL", "24"}, {"DIGEST_TIMEZONE", "Mars/Olympus"}, {"EMAIL_CLAIM_LEASE", "1s"}} {
		t.Run(kv[0]+kv[1], func(t *testing.T) {
			t.Setenv(kv[0], kv[1])
			if run(context.Background()) == nil {
				t.Fatal("invalid worker setting accepted")
			}
		})
	}
	c, cancel := context.WithCancel(context.Background())
	cancel()
	if run(c) == nil {
		t.Fatal("cancelled startup succeeded")
	}
	s := &settings{}
	_ = s.duration("NOT_A_DURATION", time.Second)
	t.Setenv("BAD_DURATION", "x")
	s.duration("BAD_DURATION", time.Second)
	if s.err == nil {
		t.Fatal("duration error lost")
	}
	t.Setenv("BAD_FLOAT", "x")
	s.decimal("BAD_FLOAT", 0.6)
	if s.err == nil {
		t.Fatal("decimal error lost")
	}
}
func freeAddr(t *testing.T) string {
	t.Helper()
	l, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	s := l.Addr().String()
	l.Close()
	return s
}
func TestPrivateProbesAndShutdown(t *testing.T) {
	addr := freeAddr(t)
	t.Setenv("HEALTH_ADDR", addr)
	checker := telemetry.NewChecker(serviceName, "test", nil)
	metrics := telemetry.NewMetrics(serviceName)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	stopped := make(chan struct{})
	go func() {
		done <- serve(ctx, checker, metrics, time.Second, func(ctx context.Context) error { <-ctx.Done(); close(stopped); return nil })
	}()
	client := &http.Client{Timeout: time.Second}
	defer client.CloseIdleConnections()
	until := time.Now().Add(2 * time.Second)
	for {
		if healthcheck(context.Background()) == nil {
			break
		}
		if time.Now().After(until) {
			t.Fatal("probes did not start")
		}
		time.Sleep(time.Millisecond)
	}
	for _, p := range []string{"/healthz", "/readyz", "/metrics", "/api/v1/resources"} {
		res, e := client.Get("http://" + addr + p)
		if e != nil {
			t.Fatal(e)
		}
		res.Body.Close()
		want := 200
		if strings.HasPrefix(p, "/api") {
			want = 404
		}
		if res.StatusCode != want {
			t.Fatal(p, res.StatusCode)
		}
	}
	checker.SetDraining(true)
	res, e := client.Get("http://" + addr + "/readyz")
	if e != nil {
		t.Fatal(e)
	}
	res.Body.Close()
	if res.StatusCode != 503 {
		t.Fatal("drain must fail readiness")
	}
	cancel()
	select {
	case e := <-done:
		if e != nil {
			t.Fatal(e)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("shutdown hung")
	}
	select {
	case <-stopped:
	default:
		t.Fatal("loop not stopped")
	}
	if !checker.IsDraining() {
		t.Fatal("not draining")
	}
	if healthcheck(context.Background()) == nil {
		t.Fatal("listener still open")
	}
}
func TestProbeFailureAndFatalLoop(t *testing.T) {
	for _, a := range []string{"bad", ":0", ":70000"} {
		t.Setenv("HEALTH_ADDR", a)
		if healthcheck(context.Background()) == nil {
			t.Fatal(a)
		}
	}
	t.Setenv("HEALTH_ADDR", freeAddr(t))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	want := errors.New("fatal loop")
	if serve(ctx, telemetry.NewChecker(serviceName, "test", nil), telemetry.NewMetrics(serviceName), time.Second, func(context.Context) error { return want }) != want {
		t.Fatal("fatal loop failure lost")
	}
	if os.Getenv("HEALTH_ADDR") == "" {
		t.Fatal("missing health address")
	}
}
