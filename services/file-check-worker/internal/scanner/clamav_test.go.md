# `services/file-check-worker/internal/scanner/clamav_test.go`

## Test contract
Implement tests for sibling `clamav.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Unit tests (`clamav_test.go`) using an in-process `net.Listen("tcp", "127.0.0.1:0")` mock `clamd` server:
  - `Ping` sends `"zPING\x00"`, accepts `"PONG\x00"`, and returns `ErrScannerUnavailable` on closed port or bad reply.
  - `ScanReader` verifies exact `"zINSTREAM\x00"` framing (4-byte big-endian chunk lengths + payload + `0x00000000` terminator) and returns `AVClean` on `"stream: OK\x00"`.
  - Infected mock response `"stream: Win.Test.EICAR_HDB-1 FOUND\x00"` returns `errors.Is(err, ErrInfected)`, `Status == AVInfected`, and `Signature == "Win.Test.EICAR_HDB-1"`.
  - Error mock response `"stream: INSTREAM size limit exceeded. ERROR\x00"` or hanging server past `ScanTimeout` returns `errors.Is(err, ErrScannerUnavailable)` and `Status == AVError`.
  - Context cancellation during an active stream closes the socket and returns promptly without waiting for `ScanTimeout`.

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
