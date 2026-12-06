# `services/file-check-worker/internal/repository/check_repo_test.go`

## Test contract
Implement tests for sibling `check_repo.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Integration tests (`check_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - Concurrent `ClaimJob` calls on the same `jobID` allow exactly one worker to claim (`attempts == 1`, `claimed == true`) and return `claimed == false` to the second caller.
  - `MarkRevisionPassed` passes `resources_state_guard` (requires `upload_completed_at IS NOT NULL`), creates `resource_duplicate_flags` for same-course titles `>= 0.60`, inserts `file_hash_claims`, writes the content-check outbox event and leaves the resource in `processing` until content scoring completes.
  - Concurrent `MarkRevisionPassed` with identical SHA-256 across two different resources succeeds for the first and returns `*HashDuplicateError` for the second (`CHK3`).
  - `RejectRevision` with infected/spoofed/duplicate files records `audit_log` (`actor_id IS NULL`), sets `storage_state = 'deleted'`, leaves `detected_format = NULL` when unverified, and transitions resource to `rejected`.
  - `MarkCheckFailed` and `FailExpiredExhaustedJobs` transition to `check_failed` while preserving `resources` and `resource_revisions` metadata (`CHK6`, `REL3`).

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
