# `services/notification-worker/internal/scheduler/digest.go`

## Purpose
Runs the periodic background scheduling and retry loops for `notification-worker` (`NOTF2`, `NOTF3`, `NOTF6`, `REL1`, `REL3`, `SEC7`): (1) sweeping due `public.email_deliveries` rows (`FOR UPDATE SKIP LOCKED`) and retrying transient SMTP failures with bounded exponential backoff, and (2) enqueuing and dispatching daily moderator queue summary digests (`NOTF3`) at or after `DigestHourLocal` (`09:00 Asia/Karachi` by default) with PostgreSQL-enforced multi-replica deduplication.

## Imports
- `context`
- `errors`
- `fmt`
- `log/slog`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/notification-worker/internal/mailer`
- `github.com/nustverse/nustverse/services/notification-worker/internal/repository`

## Exports
```go
package scheduler

type SchedulerConfig struct {
	EmailSweepEvery  time.Duration // default 30s
	DigestCheckEvery time.Duration // default 1m
	DigestHourLocal  int           // 0..23, default 9 (09:00 Asia/Karachi)
	DigestTimezone   string        // default "Asia/Karachi"
	MaxEmailAttempts int           // default 5
	SweepBatchSize   int           // default 50
	ClaimLease       time.Duration // default 60s
}

type DigestScheduler struct {
	repo   repository.DeliveryRepository
	mailer mailer.Mailer
	cfg    SchedulerConfig
	loc    *time.Location
	logger *slog.Logger
}

func NewDigestScheduler(
	repo repository.DeliveryRepository,
	mail mailer.Mailer,
	cfg SchedulerConfig,
	logger *slog.Logger,
) (*DigestScheduler, error)

func (s *DigestScheduler) Run(ctx context.Context) error
func (s *DigestScheduler) SweepPendingEmails(ctx context.Context) (int, error)
func (s *DigestScheduler) TriggerDailyDigestIfDue(ctx context.Context, now time.Time) (int, error)
```

Internal helpers & constants:
```go
const (
	defaultSMTPDispatchTimeout = 15 * time.Second
	maxBatchesPerSweep         = 20
)

var errSuppressDelivery = errors.New("suppress email delivery")

func applySchedulerDefaults(cfg SchedulerConfig) (SchedulerConfig, error)
func (s *DigestScheduler) dispatchEmailJob(ctx context.Context, job repository.EmailJob) (sent bool, err error)
func (s *DigestScheduler) renderJobMessage(ctx context.Context, job repository.EmailJob) (mailer.EmailMessage, string, error)
func emailRetryBackoff(attempts int) time.Duration
```

## Connections to Other Files
- Constructed and started in `services/notification-worker/cmd/worker/main.go`.
- Calls `repository.DeliveryRepository` (`services/notification-worker/internal/repository/delivery_repo.go`):
  - `ClaimDueEmailDeliveries`
  - `MarkEmailSent`
  - `ScheduleEmailRetry`
  - `SuppressEmailDelivery`
  - `MarkEmailTerminalFailure`
  - `EnqueueDailyModeratorDigests`
  - `LoadModeratorDigestCounts`
- Calls `mailer.Mailer` (`services/notification-worker/internal/mailer/smtp.go`) for `RenderChangesRequested`, `RenderRejected`, `RenderModeratorDigest`, and `Send`.
- Complements `services/notification-worker/internal/consumer/event_handler.go`, which hands off transient immediate-send failures to `public.email_deliveries` for retry by `SweepPendingEmails`.

## Endpoints / Logic Owned
*(Background scheduler ; exposes no HTTP routes directly.)*

- **Construction & Defaults (`NewDigestScheduler`, `applySchedulerDefaults`)**:
  - Validates non-nil `repo` and `mail` (defaults `logger` to `slog.Default()` if `nil`).
  - Applies defaults for zero fields: `EmailSweepEvery = 30s`, `DigestCheckEvery = 1m`, `DigestTimezone = "Asia/Karachi"`, `MaxEmailAttempts = 5`, `SweepBatchSize = 50`, `ClaimLease = 60s`.
  - Rejects `DigestHourLocal < 0 || DigestHourLocal > 23` (`DigestHourLocal == 0` is valid for midnight).
  - Loads `loc, err := time.LoadLocation(cfg.DigestTimezone)`; returns wrapped error immediately at startup if timezone data is invalid.
- **Dual Periodic Loop (`Run`)**:
  - Runs an immediate startup pass (`SweepPendingEmails(ctx)` then `TriggerDailyDigestIfDue(ctx, time.Now())`) so missed work during restarts/downtime is caught up immediately (`REL1`, `REL3`), logging non-context errors at `slog.Warn`.
  - Creates `emailTicker := time.NewTicker(s.cfg.EmailSweepEvery)` and `digestTicker := time.NewTicker(s.cfg.DigestCheckEvery)` (`defer Stop()` on both).
  - Loops in `select` until `ctx.Done()`:
    - On `emailTicker.C`: calls `SweepPendingEmails(ctx)`.
    - On `digestTicker.C`: calls `TriggerDailyDigestIfDue(ctx, time.Now())`.
    - On `<-ctx.Done()`: returns `nil` cleanly so `errgroup` in `main.go` exits gracefully without error.
- **Daily Moderator Digest Scheduling (`TriggerDailyDigestIfDue`, `NOTF3`)**:
  - Converts `localNow := now.In(s.loc)`.
  - If `localNow.Hour() < s.cfg.DigestHourLocal`: returns `(0, nil)`.
  - Computes `digestDate := time.Date(localNow.Year(), localNow.Month(), localNow.Day(), 0, 0, 0, 0, time.UTC)` (SQL `date` value for `public.email_deliveries.digest_date`).
  - Calls `inserted, err := s.repo.EnqueueDailyModeratorDigests(ctx, digestDate)`:
    - Inserts one `'moderator_digest'` row (`event_id = NULL`, `digest_date = $1`) per active verified moderator who has `email_enabled = true` and at least one `pending_review` item in `public.moderation_queue` within their `moderator_scopes` excluding their own uploads (`r.uploader_id <> s.user_id`).
    - Multi-replica and minute-tick idempotency is guaranteed by `UNIQUE NULLS NOT DISTINCT (user_id, kind, event_id, digest_date)` (`20261125000600`) with `ON CONFLICT DO NOTHING`.
    - Also recovers cleanly if the worker was offline at `09:00` and starts later the same day (`localNow.Hour() >= DigestHourLocal`).
  - If `inserted > 0`, immediately invokes `SweepPendingEmails(ctx)` so digests dispatch promptly without waiting for the next `emailTicker`.
- **Email Retry & Dispatch (`SweepPendingEmails`, `dispatchEmailJob`)**:
  - Loops up to `maxBatchesPerSweep` (`20`) batches while `ctx.Err() == nil`, returning total `sentCount`:
    1. Calls `jobs, err := s.repo.ClaimDueEmailDeliveries(ctx, s.cfg.SweepBatchSize, s.cfg.ClaimLease)` (uses `FOR UPDATE SKIP LOCKED` on `email_deliveries_pending_idx`, increments `attempts`, and sets `available_at = now() + ClaimLease`).
    2. Processes each claimed `EmailJob`:
       - **Opt-out check (`NOTF6`)**: if `!job.EmailEnabled`, calls `s.repo.SuppressEmailDelivery(ctx, job.ID, "suppressed: user opted out of email")`.
       - **Render message (`renderJobMessage`)**:
         - `"changes_requested"` / `"rejected"`: if `job.ResourceID == nil` (e.g., resource permanently removed by admin per `ADM3` before retry), returns `(EmailMessage{}, "suppressed: resource no longer exists", errSuppressDelivery)` and calls `SuppressEmailDelivery` instead of dereferencing `nil`. Otherwise hydrates `mailer.ResourceDecisionEmailData` (defaulting nil `Title`/`CourseCode`/`Reason` safely) and calls `RenderChangesRequested` or `RenderRejected`.
         - `"moderator_digest"`: queries live `pending, escalated, err := s.repo.LoadModeratorDigestCounts(ctx, job.UserID)`; if `pending == 0` (queue cleared before send), returns `errSuppressDelivery` and calls `SuppressEmailDelivery("suppressed: no pending moderation items")` rather than sending an empty `0`-item digest! Otherwise calls `RenderModeratorDigest`.
         - Unknown `kind`: calls `MarkEmailTerminalFailure` (`"unsupported email kind"`).
       - **Send & outcome classification**:
         - If `renderJobMessage` returns `errSuppressDelivery` -> `SuppressEmailDelivery`.
         - If `renderJobMessage` returns `mailer.ErrInvalidEmail` -> `MarkEmailTerminalFailure`.
         - Calls `s.mailer.Send(sendCtx, msg)` with `15s` bounded `sendCtx` timeout.
         - `err == nil`: calls `s.repo.MarkEmailSent(ctx, job.ID)` and increments `sentCount`.
         - `errors.Is(err, mailer.ErrPermanentSMTP) || errors.Is(err, mailer.ErrInvalidEmail) || job.Attempts >= s.cfg.MaxEmailAttempts`: calls `s.repo.MarkEmailTerminalFailure(ctx, job.ID, err.Error())` (sets `available_at = 'infinity'::timestamptz` and preserves `last_error` without setting `sent_at`).
         - Transient SMTP error (`job.Attempts < s.cfg.MaxEmailAttempts`): calls `s.repo.ScheduleEmailRetry(ctx, job.ID, emailRetryBackoff(job.Attempts), err.Error())`, where `emailRetryBackoff` returns `1m` (`attempts <= 1`), `5m` (`2`), `15m` (`3`), or `45m` (`>= 4`).
    3. Breaks out of the sweep loop when `len(jobs) < s.cfg.SweepBatchSize`.

## DB Tables & Columns Touched
Delegates all SQL operations to `repository.DeliveryRepository` (`services/notification-worker/internal/repository/delivery_repo.go`):
- `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`)
- `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
- `public.moderator_scopes` (`user_id`, `programme_id`), `public.programme_courses` (`programme_id`, `course_id`), `public.user_roles` (`user_id`, `role_code`)
- `public.notification_preferences` (`user_id`, `email_enabled`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `title`), `public.course_offerings`, `public.courses`, `public.audit_log`, `public.event_outbox`
- `public.profiles` (`id`, `display_name`, `suspended_at`) and `app_private.auth_user(uuid)` (`id`, `email`, `email_confirmed_at`).

## Error Handling
- Invalid `SchedulerConfig` (`DigestHourLocal` outside `0..23`, invalid `DigestTimezone`) fails fast in `NewDigestScheduler` before entering the worker loop.
- Transient DB errors on individual ticks log via `s.logger.Warn` (never crashing the worker) and recover on the next tick.
- Permanent SMTP 5xx rejections, invalid email addresses, and exhausted retry attempts (`job.Attempts >= MaxEmailAttempts`) record `last_error` and halt retries cleanly via `MarkEmailTerminalFailure` without fabricating `sent_at`.
- Opted-out users, deleted resources, and empty-queue digests are suppressed cleanly via `SuppressEmailDelivery`.
- `Run` returns `nil` on `context.Canceled`; logs only `delivery_id`, `user_id`, `kind`, `attempts`, and sanitized error text (never `job.Email` or email body contents per `SEC7`, `SEC8`).

## Config / Env Vars
Receives `SchedulerConfig` populated in `services/notification-worker/cmd/worker/main.go` (`infra/.env.example`):
- `EMAIL_SWEEP_INTERVAL` (default `30s`)
- `DIGEST_CHECK_INTERVAL` (default `1m`)
- `notifications.digest_hour` (default `9`, valid `0..23`)
- `notifications.digest_timezone` (default `"Asia/Karachi"`)
- `notifications.email_attempts` (default `5`)
- `SWEEP_BATCH_SIZE` (default `50`)
- `EMAIL_CLAIM_LEASE` (default `60s`).

## Test Notes
- Pure unit tests (`digest_test.go`) with mock `DeliveryRepository` and mock `mailer.Mailer`:
  - `NewDigestScheduler` rejects `DigestHourLocal = 24` and invalid `DigestTimezone = "Mars/Olympus"`, and defaults zero fields cleanly.
  - `TriggerDailyDigestIfDue` at `08:59 Asia/Karachi` (`03:59 UTC`) does nothing; at `09:00 Asia/Karachi` (`04:00 UTC`) calls `EnqueueDailyModeratorDigests` with that exact local `Asia/Karachi` date and triggers `SweepPendingEmails` when `inserted > 0`.
  - `SweepPendingEmails` marks successful deliveries via `MarkEmailSent`, schedules bounded backoff (`1m`, `5m`, `15m`, `45m`) on transient SMTP errors, and invokes `MarkEmailTerminalFailure` on `mailer.ErrPermanentSMTP`, `mailer.ErrInvalidEmail`, or `job.Attempts >= 5`.
  - Opted-out users (`EmailEnabled == false`), deleted-resource jobs (`ResourceID == nil`), and moderator digests with `LoadModeratorDigestCounts` returning `pending == 0` all call `SuppressEmailDelivery` without calling `mailer.Send` (`NOTF6`).
  - `Run` exits with `nil` promptly when `ctx` is cancelled.

## Backend-only delivery contract
Set EmailMessage.DeliveryID=job.ID before Send. Templates include resource IDs/reasons and queue counts,
with no links to removed UI pages. SMTP success followed by DB failure may resend; do not claim transport
exactly once. Notification preference changes are checked immediately before send, not cached indefinitely.

## Implementation corrections
SweepPendingEmails claims one row immediately before each dispatch, up to maxBatchesPerSweep*SweepBatchSize
rows per tick. A preclaimed sequential SMTP batch could otherwise expire leases before later dispatches.
ClaimLease must exceed the 15s send plus 5s outcome budget. MaxEmailAttempts is bounded at 5 to match recovery.
renderJobMessage reloads current recipient preference, status, ownership and revision before decision mail.
DispatchEmailJob(ctx, job) exposes the same path for first attempts, with 30s initial retry; scheduled retries
use the documented 1m/5m/15m/45m backoff. All sends set DeliveryID, and outcome updates carry WithAttempt.

## Runtime settings

The runtime policy supplies digest hour, minute, timezone, switches, retry limits and templates. Templates allow only documented placeholders. Substitute once, sanitize subjects and escape HTML. Each digest keeps its existing per-recipient local-date deduplication key.
