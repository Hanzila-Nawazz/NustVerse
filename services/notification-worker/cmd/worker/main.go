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

	"github.com/nustverse/nustverse/services/notification-worker/internal/consumer"
	"github.com/nustverse/nustverse/services/notification-worker/internal/mailer"
	"github.com/nustverse/nustverse/services/notification-worker/internal/repository"
	"github.com/nustverse/nustverse/services/notification-worker/internal/scheduler"
	"github.com/nustverse/nustverse/services/pkg/config"
	"github.com/nustverse/nustverse/services/pkg/db"
	"github.com/nustverse/nustverse/services/pkg/events"
	"github.com/nustverse/nustverse/services/pkg/middleware"
	"github.com/nustverse/nustverse/services/pkg/telemetry"
)

var version = "dev"

const serviceName = "notification-worker"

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
	handlerCfg := consumer.HandlerConfig{Concurrency: settings.integer("WORKER_CONCURRENCY", 1), AckWait: settings.duration("NOTIFICATION_ACK_WAIT", 30*time.Second), MaxDeliver: settings.integer("NOTIFICATION_MAX_DELIVER", 5), MaxAckPending: settings.integer("NOTIFICATION_MAX_ACK_PENDING", 32), FetchBatch: settings.integer("NOTIFICATION_FETCH_BATCH", 16), FetchMaxWait: settings.duration("NOTIFICATION_FETCH_MAX_WAIT", 5*time.Second)}
	schedulerCfg := scheduler.SchedulerConfig{EmailSweepEvery: settings.duration("EMAIL_SWEEP_INTERVAL", 30*time.Second), DigestCheckEvery: settings.duration("DIGEST_CHECK_INTERVAL", time.Minute), DigestHourLocal: settings.integer("DIGEST_HOUR_LOCAL", 9), DigestTimezone: settings.text("DIGEST_TIMEZONE", "Asia/Karachi"), MaxEmailAttempts: settings.integer("MAX_EMAIL_ATTEMPTS", 5), SweepBatchSize: settings.integer("SWEEP_BATCH_SIZE", 50), ClaimLease: settings.duration("EMAIL_CLAIM_LEASE", time.Minute)}
	if settings.err != nil {
		return settings.err
	}
	// Validate runtime settings before opening any connection.
	if handlerCfg.Concurrency < 1 || handlerCfg.Concurrency > 4 || handlerCfg.AckWait <= 20*time.Second || handlerCfg.MaxDeliver < 1 || handlerCfg.MaxAckPending < 1 || handlerCfg.FetchBatch < 1 || handlerCfg.FetchBatch > handlerCfg.MaxAckPending || handlerCfg.FetchMaxWait <= 0 || schedulerCfg.EmailSweepEvery <= 0 || schedulerCfg.DigestCheckEvery <= 0 || schedulerCfg.MaxEmailAttempts < 1 || schedulerCfg.MaxEmailAttempts > 5 || schedulerCfg.SweepBatchSize < 1 || schedulerCfg.SweepBatchSize > 500 || schedulerCfg.ClaimLease <= 20*time.Second || schedulerCfg.DigestHourLocal < 0 || schedulerCfg.DigestHourLocal > 23 {
		return errors.New("invalid notification worker settings")
	}
	if _, e = time.LoadLocation(schedulerCfg.DigestTimezone); e != nil {
		return errors.New("invalid digest timezone")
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
	repo := repository.NewDeliveryRepo(pool)
	mail := mailer.NewSMTPMailer(cfg.SMTP, l)
	handler := consumer.NewEventHandler(repo, mail, broker, handlerCfg, l)
	if e = handler.Validate(); e != nil {
		return e
	}
	scheduler, e := scheduler.NewDigestScheduler(repo, mail, schedulerCfg, l)
	if e != nil {
		return e
	}
	relay := events.NewOutboxRelay(pool, broker, cfg.NATS, l)
	metrics := handler.Metrics
	backlog := func(ctx context.Context) error {
		tick := time.NewTicker(5 * time.Second)
		defer tick.Stop()
		for {
			bounded, cancel := context.WithTimeout(ctx, 2*time.Second)
			n, e := relay.PendingCount(bounded)
			cancel()
			if e == nil {
				metrics.SetBacklog(n)
			}
			select {
			case <-ctx.Done():
				return nil
			case <-tick.C:
			}
		}
	}
	ready, _ := checker.CheckReady(start)
	if !ready {
		return errors.New("worker startup dependencies unavailable")
	}
	cancel()
	return serve(ctx, checker, metrics, cfg.Server.ShutdownTimeout, handler.Run, scheduler.Run, relay.Run, backlog)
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
