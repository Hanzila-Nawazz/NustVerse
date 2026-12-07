# `services/file-check-worker/cmd/worker/main.go`

## Exports and runtime
Package main; func main(); var version="dev"; internal func run(ctx context.Context)error.
Import context, signal/syscall, slog, errgroup, config/db/events/middleware/telemetry and worker packages.
config.Load("file-check-worker") validates only this worker env groups; structured logs redacted.
Initialize dependencies in bounded 15s startup, errgroup owns consumer loops and health/metrics server.
HEALTH_ADDR default :8080, only GET /healthz /readyz /metrics, private ports. No HTTP framework/router.
Construct CheckRepo, storage.NewClient, scanner.NewClamAVClient, scanner.NewSignatureInspector,
extractor.NewTextExtractor and consumer.NewJobRunner using their sibling contracts. Run JobRunner with NATS
intake and DB recovery sweeper only. No outbox relay here. Dependencies postgres/NATS/ClamAV/MinIO readiness.
Runtime fields match consumer.RunnerConfig: Concurrency from WORKER_CONCURRENCY(default1 local),
JobLease FILE_CHECK_JOB_LEASE(3m), SweepInterval FILE_CHECK_SWEEP_INTERVAL(30s), AckWait
FILE_CHECK_ACK_WAIT(3m), MaxDeliver FILE_CHECK_MAX_DELIVER(5), MaxFileBytes uploads.max_bytes(25)*MiB,
MaxExtractPages checks.extract_pages(50), SimilarityMin checks.title_similarity(0.60). Enforce positive limits,
concurrency1..4 local, bytes<=25MiB/pages<=50, similarity0.6..1, job deadline110s<lease/ackWait.
DB recovery of previously NATS-triggered rows is permitted, never a public HTTP scan trigger.

On SIGTERM mark draining503 before cancelling fetch loops, permit bounded 30s in-flight cleanup then
close health server/NATS/pool. Interrupted leases expire for retry. Fatal goroutine errors cancel siblings.
Tests main_test.go: missing config fails safely, startup dependency failure, no API paths, probe/drain lifecycle,
context cancellation stops loops and releases clients, no goroutine leaks. No live remote startup in tests.

## Local image health flag
main accepts --healthcheck: bounded 2s HTTP GET127.0.0.1:8080/healthz (port from HEALTH_ADDR),
exit0 for200 or1 otherwise; do not load DB/Auth secrets or start worker loops in this mode. No arbitrary
external URL accepted. Tests cover listener failure and healthy response. Normal startup mounts metrics
with telemetry.ServeHealthWithMetrics, using the same checker and static-label metrics instance.
