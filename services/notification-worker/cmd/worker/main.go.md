# `services/notification-worker/cmd/worker/main.go`

## Exports and runtime
Package main; func main(); var version="dev"; internal func run(ctx context.Context)error.
Import context, signal/syscall, slog, errgroup, config/db/events/middleware/telemetry and worker packages.
config.Load("notification-worker") validates only this worker env groups; structured logs redacted.
Initialize dependencies in bounded 15s startup, errgroup owns consumer loops and health/metrics server.
HEALTH_ADDR default :8080, only GET /healthz /readyz /metrics, private ports. No HTTP framework/router.
Construct repository.NewDeliveryRepo, mailer.NewSMTPMailer, consumer.NewEventHandler,
scheduler.NewDigestScheduler and events.NewOutboxRelay. Run durable relay for BOTH event topics,
status-change NATS consumption and digest/email retry scheduler. Dependencies postgres/NATS readiness;
SMTP errors persist delivery for retries, never crash on each failed email.
Runtime settings: WORKER_CONCURRENCY(default1 local), NOTIFICATION_ACK_WAIT(30s),
NOTIFICATION_MAX_DELIVER(5), NOTIFICATION_MAX_ACK_PENDING(32), NOTIFICATION_FETCH_BATCH(16),
NOTIFICATION_FETCH_MAX_WAIT(5s), EMAIL_SWEEP_INTERVAL(30s), notifications.digest_hour(9),
DIGEST_CHECK_INTERVAL(1m), notifications.digest_timezone(Asia/Karachi), notifications.email_attempts(5), SWEEP_BATCH_SIZE(50),
EMAIL_CLAIM_LEASE(60s). Validate positive bounds/hour0..23/timezone; digest/email recovery timers are local
background scheduling, not HTTP entrypoints. No alternate DB-to-notification bypass consumer.

On SIGTERM mark draining503 before cancelling fetch loops, permit bounded 30s in-flight cleanup then
close health server/NATS/pool. Interrupted leases expire for retry. Fatal goroutine errors cancel siblings.
Tests main_test.go: missing config fails safely, startup dependency failure, no API paths, probe/drain lifecycle,
context cancellation stops loops and releases clients, no goroutine leaks. No live remote startup in tests.

## Local image health flag
main accepts --healthcheck: bounded 2s HTTP GET127.0.0.1:8080/healthz (port from HEALTH_ADDR),
exit0 for200 or1 otherwise; do not load DB/Auth secrets or start worker loops in this mode. No arbitrary
external URL accepted. Tests cover listener failure and healthy response. Normal startup mounts metrics
with telemetry.ServeHealthWithMetrics, using the same checker and static-label metrics instance.
