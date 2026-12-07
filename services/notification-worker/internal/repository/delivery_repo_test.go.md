# `services/notification-worker/internal/repository/delivery_repo_test.go`

## Test contract
Implement tests for sibling `delivery_repo.go` using Go testing and synthetic local fixtures.
No hosted service, real student data, secrets or production SMTP. Use standard-library fakes and local
loopback listeners; explicitly gated integration may use disposable local Docker only.

- Integration tests (`delivery_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `CreateInboxNotifications` is idempotent on repeat `(user_id, event_id, kind)` calls (`public.notifications` row count stays exact).
  - `ListScopedModeratorIDs` returns each eligible moderator once even when the moderator holds multiple batch rows in `moderator_scopes` or multiple shared programmes for `course_id`, and excludes `excludeUserID`.
  - `EnqueueEmailDelivery` skips opted-out users (`notification_preferences.email_enabled = false`) and returns `nil` on duplicate `event_id`.
  - Concurrent `ClaimDueEmailDeliveries` calls claim disjoint `email_deliveries` rows via `FOR UPDATE SKIP LOCKED`, and hydrate `moderator_digest` and deleted-resource rows cleanly with `LEFT JOIN`.
  - `EnqueueDailyModeratorDigests` called concurrently by two workers for the same `digest_date` inserts each moderator once (`UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)`) and excludes moderators whose only pending resource is their own upload.
  - `LoadModeratorDigestCounts` accurately separates total pending vs `escalation_at <= now()` (`>72h`).

Run with the owning module's go build/vet/test gates. Worker coverage is measured independently,>=60%;
shared packages are included in CI coverage reports. Assert externally meaningful behavior and error/cleanup
outcomes, not private implementation line order. No skipped tests presented as passed.
