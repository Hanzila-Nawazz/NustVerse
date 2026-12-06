# `services/notification-worker/internal/scheduler/digest_test.go`

## Test contract
Implement tests for sibling `digest.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Pure unit tests (`digest_test.go`) with mock `DeliveryRepository` and mock `mailer.Mailer`:
  - `NewDigestScheduler` rejects `DigestHourLocal = 24` and invalid `DigestTimezone = "Mars/Olympus"`, and defaults zero fields cleanly.
  - `TriggerDailyDigestIfDue` at `08:59 Asia/Karachi` (`03:59 UTC`) does nothing; at `09:00 Asia/Karachi` (`04:00 UTC`) calls `EnqueueDailyModeratorDigests` with that exact local `Asia/Karachi` date and triggers `SweepPendingEmails` when `inserted > 0`.
  - `SweepPendingEmails` marks successful deliveries via `MarkEmailSent`, schedules bounded backoff (`1m`, `5m`, `15m`, `45m`) on transient SMTP errors, and invokes `MarkEmailTerminalFailure` on `mailer.ErrPermanentSMTP`, `mailer.ErrInvalidEmail`, or `job.Attempts >= 5`.
  - Opted-out users (`EmailEnabled == false`), deleted-resource jobs (`ResourceID == nil`), and moderator digests with `LoadModeratorDigestCounts` returning `pending == 0` all call `SuppressEmailDelivery` without calling `mailer.Send` (`NOTF6`).
  - `Run` exits with `nil` promptly when `ctx` is cancelled.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.

## Runtime settings

Verify that editable templates substitute once, sanitize subjects, and escape HTML.
