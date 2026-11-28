// Package telemetry serves private worker probes and bounded operational metrics.
package telemetry

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
	"time"
)

type Pinger interface{ Ping(context.Context) error }
type CheckFunc func(context.Context) error
type DependencyCheck struct {
	Name    string
	Timeout time.Duration
	Check   CheckFunc
}
type HealthReport struct {
	Service      string            `json:"service"`
	Version      string            `json:"version"`
	Status       string            `json:"status"`
	Dependencies map[string]string `json:"dependencies,omitempty"`
}
type Checker struct {
	service, version string
	logger           *slog.Logger
	mu               sync.RWMutex
	checks           []DependencyCheck
	draining         atomic.Bool
}

func NewChecker(serviceName, version string, logger *slog.Logger, checks ...DependencyCheck) *Checker {
	if logger == nil {
		logger = slog.Default()
	}
	c := &Checker{service: serviceName, version: version, logger: logger}
	for _, check := range checks {
		c.AddCheck(check)
	}
	return c
}
func (c *Checker) AddCheck(check DependencyCheck) {
	if check.Timeout <= 0 {
		check.Timeout = 2 * time.Second
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for i, d := range c.checks {
		if d.Name == check.Name {
			c.checks[i] = check
			return
		}
	}
	c.checks = append(c.checks, check)
}
func (c *Checker) SetDraining(v bool) { c.draining.Store(v) }
func (c *Checker) IsDraining() bool   { return c.draining.Load() }
func PingerCheck(name string, timeout time.Duration, p Pinger) DependencyCheck {
	return FuncCheck(name, timeout, p.Ping)
}
func FuncCheck(name string, timeout time.Duration, fn CheckFunc) DependencyCheck {
	return DependencyCheck{Name: name, Timeout: timeout, Check: fn}
}
func (c *Checker) CheckReady(ctx context.Context) (bool, HealthReport) {
	report := HealthReport{Service: c.service, Version: c.version, Status: "ok", Dependencies: map[string]string{}}
	if c.IsDraining() {
		report.Status = "draining"
		return false, report
	}
	c.mu.RLock()
	checks := append([]DependencyCheck(nil), c.checks...)
	c.mu.RUnlock()
	type result struct{ name, status string }
	results := make(chan result, len(checks))
	for _, d := range checks {
		go func(d DependencyCheck) {
			bounded, cancel := context.WithTimeout(ctx, d.Timeout)
			defer cancel()
			done := make(chan error, 1)
			go func() {
				if d.Check == nil {
					done <- errors.New("missing dependency check")
					return
				}
				done <- d.Check(bounded)
			}()
			status := "ok"
			select {
			case err := <-done:
				if err != nil {
					status = "unavailable"
				}
			case <-bounded.Done():
				status = "timeout"
			}
			results <- result{d.Name, status}
		}(d)
	}
	ready := true
	for range checks {
		r := <-results
		report.Dependencies[r.name] = r.status
		if r.status != "ok" {
			ready = false
		}
	}
	if ctx.Err() != nil {
		ready = false
	}
	if !ready {
		report.Status = "unavailable"
	}
	if c.IsDraining() {
		ready = false
		report.Status = "draining"
	}
	return ready, report
}
func writeHealth(w http.ResponseWriter, status int, r HealthReport) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(r)
}
func (c *Checker) LivenessHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		writeHealth(w, 200, HealthReport{Service: c.service, Version: c.version, Status: "ok"})
	}
}
func (c *Checker) ReadinessHandler() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		ready, report := c.CheckReady(r.Context())
		status := 503
		if ready {
			status = 200
		}
		writeHealth(w, status, report)
	}
}
func ServeHealth(ctx context.Context, addr string, checker *Checker, logger *slog.Logger) error {
	return ServeHealthWithMetrics(ctx, addr, checker, nil, logger)
}
func ServeHealthWithMetrics(ctx context.Context, addr string, checker *Checker, metrics *Metrics, logger *slog.Logger) error {
	if err := ctx.Err(); err != nil {
		return nil
	}
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return errors.New("health listener failed")
	}
	return serveHealthListener(ctx, listener, checker, metrics, logger)
}
func serveHealthListener(ctx context.Context, listener net.Listener, checker *Checker, metrics *Metrics, logger *slog.Logger) error {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", checker.LivenessHandler())
	mux.HandleFunc("GET /readyz", checker.ReadinessHandler())
	if metrics != nil {
		mux.Handle("GET /metrics", metrics.Handler())
	}
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 8192}
	finished := make(chan struct{})
	shutdownDone := make(chan struct{})
	defer close(finished)
	go func() {
		defer close(shutdownDone)
		select {
		case <-ctx.Done():
			checker.SetDraining(true)
			shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			if err := srv.Shutdown(shutdown); err != nil {
				_ = srv.Close()
			}
		case <-finished:
		}
	}()
	err := srv.Serve(listener)
	if errors.Is(err, http.ErrServerClosed) {
		<-shutdownDone
		return nil
	}
	if err != nil {
		return errors.New("health server failed")
	}
	return nil
}
