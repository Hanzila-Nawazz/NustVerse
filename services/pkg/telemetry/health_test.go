package telemetry

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type fakePinger struct{}

func (fakePinger) Ping(context.Context) error { return nil }
func TestReadinessAndLiveness(t *testing.T) {
	c := NewChecker("file-check-worker", "test", nil, PingerCheck("postgres", time.Second, fakePinger{}))
	for _, path := range []string{"live", "ready"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "/", nil)
		if path == "live" {
			c.LivenessHandler()(w, r)
		} else {
			c.ReadinessHandler()(w, r)
		}
		if w.Code != 200 {
			t.Fatal(w.Code)
		}
	}
	c.AddCheck(FuncCheck("nats", time.Second, func(context.Context) error { return errors.New("secret-dsn") }))
	w := httptest.NewRecorder()
	c.ReadinessHandler()(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 503 || strings.Contains(w.Body.String(), "secret-dsn") {
		t.Fatal(w.Body.String())
	}
	c.SetDraining(true)
	ok, report := c.CheckReady(context.Background())
	if ok || report.Status != "draining" || !c.IsDraining() {
		t.Fatal(report)
	}
	w = httptest.NewRecorder()
	c.LivenessHandler()(w, httptest.NewRequest("GET", "/", nil))
	if w.Code != 200 {
		t.Fatal("draining killed liveness")
	}
	w = httptest.NewRecorder()
	c.LivenessHandler()(w, httptest.NewRequest("POST", "/", nil))
	if w.Code != 405 {
		t.Fatal(w.Code)
	}
}
func TestDependencyTimeoutAndConcurrentAdd(t *testing.T) {
	c := NewChecker("notification-worker", "test", nil, FuncCheck("slow", 10*time.Millisecond, func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }))
	start := time.Now()
	ok, report := c.CheckReady(context.Background())
	if ok || report.Dependencies["slow"] == "ok" || time.Since(start) > time.Second {
		t.Fatal(report)
	}
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			c.AddCheck(FuncCheck("fast", 0, func(context.Context) error { return nil }))
			_, _ = c.CheckReady(context.Background())
		}()
	}
	wg.Wait()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if ready, _ := c.CheckReady(ctx); ready {
		t.Fatal("cancelled ready")
	}
}
func TestHealthServerGracefulCloseAndMetrics(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c := NewChecker("notification-worker", "test", nil)
	done := make(chan error, 1)
	go func() {
		done <- serveHealthListener(ctx, listener, c, NewMetrics("notification-worker"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	}()
	client := &http.Client{Timeout: time.Second}
	defer client.CloseIdleConnections()
	for _, path := range []string{"healthz", "readyz", "metrics", "api/v1/resources"} {
		resp, err := client.Get("http://" + listener.Addr().String() + "/" + path)
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()
		expected := 200
		if path == "api/v1/resources" {
			expected = 404
		}
		if resp.StatusCode != expected {
			t.Fatal(resp.StatusCode)
		}
	}
	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("server did not close")
	}
	if !c.IsDraining() {
		t.Fatal("not draining")
	}
	if err = ServeHealth(ctx, "invalid", c, nil); err != nil {
		t.Fatal(err)
	}
	if err = ServeHealth(context.Background(), "invalid", c, nil); err == nil {
		t.Fatal("invalid listener")
	}
}

func TestServerWaitsForActiveReadinessRequest(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	checker := NewChecker("notification-worker", "test", nil, FuncCheck("dependency", time.Second, func(context.Context) error { once.Do(func() { close(started) }); <-release; return nil }))
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var releaseOnce sync.Once
	unblock := func() { releaseOnce.Do(func() { close(release) }) }
	defer unblock()
	done := make(chan error, 1)
	go func() { done <- serveHealthListener(ctx, listener, checker, nil, nil) }()
	client := &http.Client{Timeout: 2 * time.Second}
	defer client.CloseIdleConnections()
	response := make(chan error, 1)
	go func() {
		resp, e := client.Get("http://" + listener.Addr().String() + "/readyz")
		if e == nil {
			_ = resp.Body.Close()
		}
		response <- e
	}()
	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("request did not start")
	}
	cancel()
	select {
	case <-done:
		t.Fatal("server returned before draining active handler")
	case <-time.After(20 * time.Millisecond):
	}
	unblock()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(time.Second):
		t.Fatal("server failed to finish")
	}
	if err = <-response; err != nil {
		t.Fatal(err)
	}
}
