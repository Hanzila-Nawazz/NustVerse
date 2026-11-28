# `services/pkg/events/outbox_test.go`

## Test contract
Implement tests for sibling `outbox.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Unit tests (`outbox_test.go`) with mock `Publisher`:
  - Empty `event_outbox` returns `(0, nil)` without issuing an `UPDATE`.
  - Full batch (`processed == batchSize`) triggers immediate re-poll without waiting `pollInterval`.
  - Partial failure at message #3 of 5 marks #1 and #2 `delivered_at IS NOT NULL`, leaves #3–#5 `delivered_at IS NULL`, and returns `(2, publishErr)`.
  - `Run` backs off up to `10s` on repeated failures, resets backoff after recovery, and returns `nil` cleanly on context cancellation.
- Integration test against local PostgreSQL 17.12 (`supabase/migrations/20261125000600_create_notifications.sql`):
  - Concurrent `RelayOnce` invocations across two goroutines claim disjoint rows via `FOR UPDATE SKIP LOCKED` with zero duplicate `Publish` calls.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
