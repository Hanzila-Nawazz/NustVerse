package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"golang.org/x/sync/errgroup"

	"github.com/nustverse/nustverse/services/file-check-worker/internal/consumer"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/extractor"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/repository"
	"github.com/nustverse/nustverse/services/file-check-worker/internal/scanner"
	"github.com/nustverse/nustverse/services/pkg/config"
	"github.com/nustverse/nustverse/services/pkg/db"
	"github.com/nustverse/nustverse/services/pkg/events"
	"github.com/nustverse/nustverse/services/pkg/middleware"
	"github.com/nustverse/nustverse/services/pkg/storage"
	"github.com/nustverse/nustverse/services/pkg/telemetry"
)

var version = "dev"

const serviceName = "file-check-worker"

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--healthcheck" {
		if healthcheck(context.Background()) != nil {
			os.Exit(1)
		}
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	if e := run(ctx); e != nil {
		fmt.Fprintln(os.Stderr, "worker stopped: startup or runtime failure")
		os.Exit(1)
	}
}
func healthAddr() string {
	if s := os.Getenv("HEALTH_ADDR"); s != "" {
		return s
	}
	return ":8080"
}
func healthcheck(ctx context.Context) error {
	_, port, e := net.SplitHostPort(healthAddr())
	if e != nil {
		return errors.New("invalid HEALTH_ADDR")
	}
	n, e := strconv.Atoi(port)
	if e != nil || n < 1 || n > 65535 {
		return errors.New("invalid health port")
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	req, e := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+net.JoinHostPort("127.0.0.1", port)+"/healthz", nil)
	if e != nil {
		return e
	}
	client := &http.Client{Timeout: 2 * time.Second, Transport: &http.Transport{Proxy: nil}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	defer client.CloseIdleConnections()
	res, e := client.Do(req)
	if e != nil {
		return errors.New("health probe failed")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return errors.New("unhealthy worker")
	}
	return nil
}

type settings struct{ err error }

func (s *settings) text(key, def string) string {
	v, ok := os.LookupEnv(key)
	if !ok {
		return def
	}
	return v
}
func (s *settings) integer(key string, def int) int {
	v, e := strconv.Atoi(s.text(key, strconv.Itoa(def)))
	if e != nil {
		s.err = fmt.Errorf("invalid %s", key)
	}
	return v
}
func (s *settings) duration(key string, def time.Duration) time.Duration {
	v, e := time.ParseDuration(s.text(key, def.String()))
	if e != nil {
		s.err = fmt.Errorf("invalid %s", key)
	}
	return v
}
func (s *settings) decimal(key string, def float64) float64 {
	v, e := strconv.ParseFloat(s.text(key, strconv.FormatFloat(def, 'f', -1, 64)), 32)
	if e != nil {
		s.err = fmt.Errorf("invalid %s", key)
	}
	return v
}
func run(ctx context.Context) error {
	cfg, e := config.Load(serviceName)
	if e != nil {
		return e
	}
	l := middleware.NewLogger(serviceName, cfg.Server.Env, cfg.Server.LogLevel)
	settings := &settings{}
	workerCfg := consumer.RunnerConfig{Concurrency: settings.integer("WORKER_CONCURRENCY", 1), JobLease: settings.duration("FILE_CHECK_JOB_LEASE", 3*time.Minute), SweepInterval: settings.duration("FILE_CHECK_SWEEP_INTERVAL", 30*time.Second), AckWait: settings.duration("FILE_CHECK_ACK_WAIT", 3*time.Minute), MaxDeliver: settings.integer("FILE_CHECK_MAX_DELIVER", 5), MaxFileBytes: int64(settings.integer("MAX_FILE_SIZE_MB", 25)) * (1 << 20), MaxExtractPages: settings.integer("MAX_EXTRACT_PAGES", 50), SimilarityMin: float32(settings.decimal("TITLE_SIMILARITY_MIN", 0.6))}
	if settings.err != nil {
		return settings.err
	}
	// Validate runtime settings before opening any connection.
	if workerCfg.Concurrency < 1 || workerCfg.Concurrency > 4 || workerCfg.JobLease <= 110*time.Second || workerCfg.AckWait <= 110*time.Second || workerCfg.SweepInterval <= 0 || workerCfg.MaxDeliver < 1 || workerCfg.MaxFileBytes < 1 || workerCfg.MaxFileBytes > storage.MaxFileBytes || workerCfg.MaxExtractPages < 1 || workerCfg.MaxExtractPages > 50 || !(workerCfg.SimilarityMin >= 0.6 && workerCfg.SimilarityMin <= 1) {
		return errors.New("invalid file worker settings")
	}
	start, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	pool, e := db.NewPool(start, cfg.Database)
	if e != nil {
		return e
	}
	defer pool.Close()
	broker, e := events.NewClient(start, cfg.NATS, l)
	if e != nil {
		return e
	}
	defer broker.Close()
	if _, e = broker.EnsureStream(start); e != nil {
		return e
	}
	checker := telemetry.NewChecker(serviceName, version, l, telemetry.PingerCheck("postgres", 2*time.Second, pool), telemetry.PingerCheck("nats", 2*time.Second, broker))
	store, e := storage.NewClient(start, cfg.Storage)
	if e != nil {
		return e
	}
	av := scanner.NewClamAVClient(cfg.ClamAV, l)
	checker.AddCheck(telemetry.PingerCheck("clamav", 2*time.Second, av))
	checker.AddCheck(telemetry.FuncCheck("minio", 2*time.Second, func(ctx context.Context) error {
		for _, b := range []storage.BucketKind{storage.BucketQuarantine, storage.BucketClean} {
			_, e := store.StatObject(ctx, b, "worker-readiness")
			if e != nil && !errors.Is(e, storage.ErrObjectNotFound) {
				return e
			}
		}
		return nil
	}))
	runner := consumer.NewJobRunner(repository.NewCheckRepo(pool), store, av, scanner.NewSignatureInspector(), extractor.NewTextExtractor(), broker, workerCfg, l)
	if e = runner.Validate(); e != nil {
		return e
	}
	metrics := runner.Metrics
	ready, _ := checker.CheckReady(start)
	if !ready {
		return errors.New("worker startup dependencies unavailable")
	}
	cancel()
	return serve(ctx, checker, metrics, cfg.Server.ShutdownTimeout, runner.Run)
}
func serve(ctx context.Context, checker *telemetry.Checker, metrics *telemetry.Metrics, grace time.Duration, loops ...func(context.Context) error) error {
	// Keep probes available while work drains. Cancellation first flips readiness, then stops intake.
	healthCtx, stopHealth := context.WithCancel(context.Background())
	defer stopHealth()
	work, stopWork := context.WithCancel(context.WithoutCancel(ctx))
	defer stopWork()
	finished := make(chan struct{})
	defer close(finished)
	go func() {
		select {
		case <-ctx.Done():
			checker.SetDraining(true)
			stopWork()
		case <-finished:
		}
	}()
	group, gctx := errgroup.WithContext(work)
	for _, loop := range loops {
		group.Go(func() error { return loop(gctx) })
	}
	done := make(chan error, 1)
	go func() { done <- group.Wait() }()
	probe := make(chan error, 1)
	go func() { probe <- telemetry.ServeHealthWithMetrics(healthCtx, healthAddr(), checker, metrics, nil) }()
	var result error
	select {
	case result = <-done:
		checker.SetDraining(true)
		stopWork()
	case result = <-probe:
		checker.SetDraining(true)
		stopWork()
		stopHealth()
		select {
		case <-done:
		case <-time.After(grace):
			return errors.New("worker shutdown timed out")
		}
		return result
	case <-ctx.Done():
		checker.SetDraining(true)
		stopWork()
		timer := time.NewTimer(grace)
		defer timer.Stop()
		select {
		case result = <-done:
		case <-timer.C:
			result = errors.New("worker shutdown timed out")
		}
	}
	stopHealth()
	if e := <-probe; result == nil {
		result = e
	}
	return result
}
