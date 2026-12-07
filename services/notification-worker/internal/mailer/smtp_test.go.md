# `services/notification-worker/internal/mailer/smtp_test.go`

## Test contract
Implement tests for sibling `smtp.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

Exercise the success, invalid input, cancellation, retry and resource cleanup contracts described in the sibling source blueprint using injected local boundaries.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
