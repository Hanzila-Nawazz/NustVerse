# `services/notification-worker/internal/consumer/event_handler_test.go`

## Test scope
Implement all unit Test Notes in the sibling consumer blueprint and its scanner/extractor or SMTP/repository
contracts. Use injected boundaries and synthetic payloads; no remote network. Validate NATS redelivery,
malformed messages, cancellation, DB rollback/idempotency and terminal vs retry outcomes. Include local
integration mode separately with explicit network allowlist and disposable fixtures, never shared volumes.
Measure each worker independently with go test -coverprofile=coverage.out ./...; fail CI below 60%.
