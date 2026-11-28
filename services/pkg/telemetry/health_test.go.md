# `services/pkg/telemetry/health_test.go`

## Test contract
Implement tests for sibling `health.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

Tests: probes without JWT, dependency timeout/failure, draining503, concurrent AddCheck, graceful close.


Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
