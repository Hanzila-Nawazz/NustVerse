# `services/pkg/db/postgres_test.go`

## Test contract
Implement tests for sibling `postgres.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

Tests: tx commit/rollback/cancel, pool cleanup, TLS validation, classification by SQLSTATE/constraint,
concurrent lease/hash/report fixtures locally with granted restricted test roles; denied writes otherwise.


Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
