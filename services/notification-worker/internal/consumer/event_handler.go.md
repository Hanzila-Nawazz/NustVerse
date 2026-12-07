# `services/notification-worker/internal/consumer/event_handler.go`

## Purpose
Consumes `resource.status_changed` workflow events from NATS JetStream (`NOTF1-4`, `NOTF6`, `REL3`, `20261125000600`), resolves affected recipients (uploader, scoped course moderators, and course followers), persists idempotent in-app `public.notifications` inbox rows, and enqueues + immediately attempts SMTP email delivery for uploader `changes_requested` / `rejected` decisions (`NOTF2`) while honoring email opt-out preferences (`NOTF6`) and permanent vs transient SMTP failure classification.


## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `log/slog`
- `time`
- `github.com/google/uuid`
- `golang.org/x/sync/errgroup`
- `github.com/nustverse/nustverse/services/pkg/events`
- `github.com/nustverse/nustverse/services/notification-worker/internal/mailer`
- `github.com/nustverse/nustverse/services/notification-worker/internal/repository`

## Exports
```go
package consumer

type HandlerConfig struct {
	Concurrency   int
	AckWait       time.Duration
	MaxDeliver    int
	MaxAckPending int
	FetchBatch    int
	FetchMaxWait  time.Duration
}

type EventHandler struct {
	repo   repository.DeliveryRepository
	mailer mailer.Mailer
	nats   *events.Client
	cfg    HandlerConfig
	logger *slog.Logger
}

func NewEventHandler(
	repo repository.DeliveryRepository,
	mail mailer.Mailer,
	natsClient *events.Client,
	cfg HandlerConfig,
	logger *slog.Logger,
) *EventHandler

func (h *EventHandler) Run(ctx context.Context) error
func (h *EventHandler) HandleEvent(ctx context.Context, env events.EventEnvelope) error
```

Internal helpers:
```go
func applyHandlerDefaults(cfg HandlerConfig) HandlerConfig
func (h *EventHandler) buildConsumerConfig() (events.ConsumerConfig, error)
func (h *EventHandler) processStatusChanged(ctx context.Context, env events.EventEnvelope, payload events.ResourceStatusChangedPayload) error
func (h *EventHandler) sendImmediateEmail(ctx context.Context, resCtx repository.ResourceContext, job repository.EmailJob)
func uploaderInboxKind(toStatus string) (string, bool)
func emailKindForStatus(toStatus string) (string, bool)
```

## Connections to Other Files
- Constructed and launched by `services/notification-worker/cmd/worker/main.go`.
- Consumes NATS JetStream messages via `events.Client.EnsurePullConsumer` and `events.Client.ConsumeLoop` (`services/pkg/events/nats.go`) using durable pull consumer `"notification-worker"` on `h.nats.SubjectForTopic(events.TopicResourceStatusChanged)` (`nustverse.resource.status_changed`, `infra/nats/nats.conf`).
- Reads/writes PostgreSQL via `repository.DeliveryRepository` (`services/notification-worker/internal/repository/delivery_repo.go`).
- Renders and dispatches immediate notification emails via `mailer.Mailer` (`services/notification-worker/internal/mailer/smtp.go`).
- Hands off transient immediate-send failures to `services/notification-worker/internal/scheduler/digest.go` (`SweepPendingEmails`) via `public.email_deliveries`.
- Emits notification `kind` strings consumed by the future API consumer and read via `frontend/src/lib/domain/notifications.ts`.

## Endpoints / Logic Owned
*(Background NATS JetStream consumer ; exposes no HTTP routes directly.)*

- **Consumer Lifecycle (`Run`, `buildConsumerConfig`, `applyHandlerDefaults`)**:
  - Normalizes defaults: `Concurrency = 1` (validated `1..4`), `AckWait = 30s`, `MaxDeliver = 5`, `MaxAckPending = Concurrency * 8`, `FetchBatch = 16`, and `FetchMaxWait = 5s`.
  - Resolves filter subject via `h.nats.SubjectForTopic(events.TopicResourceStatusChanged)` and ensures durable pull consumer `"notification-worker"` via `h.nats.EnsurePullConsumer`.
  - Runs `cfg.Concurrency` goroutines inside `errgroup.WithContext(ctx)`, each executing `h.nats.ConsumeLoop(groupCtx, consumer, consumerCfg, h.HandleEvent)` so multiple pods and goroutines share the durable pull consumer safely.
- **Event Parsing & Poison Isolation (`HandleEvent`)**:
  - Ignores unrecognized `env.Topic` values cleanly with a `slog.Debug` log and `nil` (acks).
  - Rejects `env.EventID == uuid.Nil`, `env.EntityID == uuid.Nil`, malformed JSON, or invalid `payload.To` / `payload.UploaderID == uuid.Nil` by wrapping `events.ErrPoisonMessage` (`ConsumeLoop` executes `msg.Term()`).
  - Unmarshals `events.ResourceStatusChangedPayload` (`from`, `to`, `uploader_id`, `offering_id`, `revision_id` matching `app_private.enqueue_workflow_event()` in `20261125000600`).
- **Recipient Fan-Out & Idempotent Persistence (`processStatusChanged`)**:
  1. Calls `resCtx, found, err := h.repo.LoadResourceContext(ctx, env.EntityID)`. If `!found` (e.g., resource permanently deleted per `ADM3`, or uploader suspended/unverified), logs `slog.Info` and returns `nil` so NATS acks cleanly without retrying forever.
  2. **Uploader Status Notification (`NOTF1`)**:
     - Maps `payload.To` via `uploaderInboxKind`:
       - `"pending_review"` -> `"resource_pending_review"`
       - `"published"` -> `"resource_published"`
       - `"changes_requested"` -> `"resource_changes_requested"`
       - `"rejected"` -> `"resource_rejected"`
       - `"hidden"` -> `"resource_hidden"`
       - `"archived"` -> `"resource_archived"`
       - `"check_failed"` -> `"resource_check_failed"`
       - (`"processing"` / `"draft"` return `("", false)` and emit no inbox row.)
     - Inserts `(resCtx.UploaderID, env.EventID, kind)` via `h.repo.CreateInboxNotifications` (`ON CONFLICT (user_id, event_id, kind) DO NOTHING`).
  3. **Moderator Queue Notification (`NOTF3`)**:
     - When `payload.To == "pending_review"`: queries `h.repo.ListScopedModeratorIDs(ctx, resCtx.CourseID, resCtx.UploaderID)` (excluding the uploader per `MOD3` no self-approval) and batch-inserts `public.notifications` with kind `"moderator_queue_item"`.
  4. **Course Follower Notification (`NOTF4`)**:
     - When `payload.To == "published"` and `payload.From != "published"` (ignores `"hidden"` -> `"published"` if undesired, or wait: `From != "published"` notifies on new publication and avoids self-notifying `resCtx.UploaderID`): queries `h.repo.ListCourseFollowerIDs(ctx, resCtx.CourseID, resCtx.UploaderID)` and batch-inserts `public.notifications` with kind `"followed_course_published"`.
  5. **Rejection / Change-Request Email (`NOTF2`, `NOTF6`)**:
     - When `payload.To` is `"changes_requested"` or `"rejected"`:
       - Calls `job, err := h.repo.EnqueueEmailDelivery(ctx, resCtx.UploaderID, env.EventID, emailKind)` (which checks `notification_preferences.email_enabled = true` and inserts into `public.email_deliveries` with `attempts = 1`, `available_at = now() + 60s`, `ON CONFLICT (user_id, kind, event_id, digest_date) DO NOTHING`).
       - If `job != nil` (first delivery and user has email enabled): calls `sendImmediateEmail(ctx, resCtx, *job)`:
         - Builds `mailer.ResourceDecisionEmailData` (`RecipientEmail: job.Email`, `RecipientName: job.DisplayName`, `ResourceID: resCtx.ResourceID`, `ResourceTitle: resCtx.Title`, `CourseCode: resCtx.CourseCode`, `Reason: deref(job.Reason)` or `deref(resCtx.LatestReason)`).
         - Renders via `h.mailer.RenderChangesRequested` or `h.mailer.RenderRejected` and sends via `h.mailer.Send` with a `15s` bounded timeout.
         - Uses a bounded `5s` `context.WithoutCancel(ctx)` DB update context to record outcome even if worker shutdown begins mid-send:
           - On `err == nil`: calls `h.repo.MarkEmailSent(dbCtx, job.ID)`.
           - On `errors.Is(err, mailer.ErrPermanentSMTP) || errors.Is(err, mailer.ErrInvalidEmail)`: calls `h.repo.MarkEmailTerminalFailure(dbCtx, job.ID, err.Error())`.
           - On transient SMTP failure: calls `h.repo.ScheduleEmailRetry(dbCtx, job.ID, 30*time.Second, err.Error())` so `DigestScheduler` retries with exponential backoff.
         - Always returns `nil` to NATS once `public.email_deliveries` owns retry durability, preventing duplicate inbox work or NATS poison loops.

## DB Tables & Columns Touched
Delegates all SQL operations to `repository.DeliveryRepository` (`services/notification-worker/internal/repository/delivery_repo.go`):
- `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`) ; INSERT idempotent
- `public.email_deliveries` (`id`, `user_id`, `event_id`, `kind`, `digest_date`, `attempts`, `available_at`, `sent_at`, `last_error`) ; INSERT/UPDATE
- `public.notification_preferences` (`user_id`, `email_enabled`)
- `public.course_follows` (`user_id`, `course_id`)
- `public.moderator_scopes` (`user_id`, `programme_id`), `public.programme_courses` (`programme_id`, `course_id`), `public.user_roles` (`user_id`, `role_code`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `title`), `public.course_offerings` (`id`, `course_id`), `public.courses` (`id`, `code`, `title`)
- `public.profiles` (`id`, `display_name`, `suspended_at`), `auth.users` (`id`, `email`, `email_confirmed_at`), `public.audit_log` (`entity_type`, `entity_id`, `reason`, `created_at`).

## Error Handling
- Invalid `EventEnvelope` or unparseable `ResourceStatusChangedPayload` wraps `events.ErrPoisonMessage` so `ConsumeLoop` calls `msg.Term()`.
- Transient PostgreSQL errors during `LoadResourceContext`, `CreateInboxNotifications`, or `EnqueueEmailDelivery` return wrapped errors so `ConsumeLoop` calls `msg.NakWithDelay(...)` and retries safely (`UNIQUE (user_id, event_id, kind)` guarantees no duplicate inbox rows).
- Immediate SMTP failures never trigger NATS redelivery once `public.email_deliveries` owns the retry row (`REL3`, `NOTF6`); permanent SMTP rejections halt immediately via `MarkEmailTerminalFailure`.
- Never logs student email addresses or email body text (`SEC7`, `SEC8`).

## Config / Env Vars
Receives `HandlerConfig` populated in `services/notification-worker/cmd/worker/main.go` (`infra/.env.example`):
- `WORKER_CONCURRENCY` (default `1`, `1..4`)
- `NOTIFICATION_ACK_WAIT` (default `30s`)
- `NOTIFICATION_MAX_DELIVER` (default `5`)
- `NOTIFICATION_MAX_ACK_PENDING` (default `32`)
- `NOTIFICATION_FETCH_BATCH` (default `16`)
- `NOTIFICATION_FETCH_MAX_WAIT` (default `5s`).

## Test Notes
- Unit tests (`event_handler_test.go`) with mock `DeliveryRepository` and mock `mailer.Mailer`:
  - `pending_review` creates `"resource_pending_review"` for uploader and `"moderator_queue_item"` for scoped moderators while excluding uploader (`MOD3`).
  - `published` creates `"resource_published"` for uploader and `"followed_course_published"` for course followers (excluding uploader) without sending email.
  - `changes_requested` and `rejected` create uploader inbox rows and enqueue + send email when `email_enabled` is true; skip email when opted out (`NOTF6`).
  - Transient SMTP failure schedules `30s` retry via `ScheduleEmailRetry` and returns `nil`; `mailer.ErrPermanentSMTP` calls `MarkEmailTerminalFailure` and returns `nil`.
  - Missing/deleted resource (`LoadResourceContext` returns `found = false`) acks cleanly (`nil`).
  - Malformed JSON payload or `uuid.Nil` IDs return `errors.Is(err, events.ErrPoisonMessage)`.

## Subject prefix contract
Resolve the filter with events.Client.SubjectForTopic("resource.status_changed") before
EnsurePullConsumer. The shown nustverse prefix is the default only. A non-default
NATS_SUBJECT_PREFIX must work for publishing and consuming together; add that unit
case. Durable names stay tied to the canonical worker directories.

## API-only event ordering and privacy
NATS delivery may reorder statuses across replicas. Use immutable event payload/timestamp for inbox kind,
then recheck current resource visibility and recipient eligibility before exposing a title or sending email.
A stale published event must not notify followers of a currently hidden resource. Missing/deleted records
are safe no-op or unavailable notices. No assumed UI routes. All SMTP dispatches set EmailMessage.DeliveryID
from persisted email_deliveries.id for stable Message-ID; SMTP acknowledgement ambiguity remains at least once.

## Implementation corrections
Validate fails invalid runtime bounds. Runner metrics record handler outcomes. Each ConsumeLoop fetches one
message to avoid serially processing a batch beyond its AckWait; FetchBatch remains the configured upper bound.
Uploader inbox kinds use immutable event status. Moderator/follower fanout and decision email require the
resource still to have that status/revision. The shared scheduler dispatch method performs the immediate
eligibility recheck, rendering, bounded send and outcome write; immediate transient backoff is 30 seconds.
Scheduler.DispatchEmailJob is the common first-attempt entrypoint, avoiding duplicate dispatch logic.

## Runtime settings

Load the current inbox and email switches before processing a status event. Immediate mail uses the same policy and delivery path as the scheduled sweep.
