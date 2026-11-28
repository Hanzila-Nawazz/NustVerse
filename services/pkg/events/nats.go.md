# `services/pkg/events/nats.go`

## Purpose
Provides the shared NATS JetStream client, durable stream and pull-consumer provisioning, typed workflow event envelopes, deduplicated publishing, and resilient pull-consumer loop for NustVerse asynchronous pipelines (`CHK1`, `NOTF1-6`, `REL3`, `PROJECT_CONTEXT.md`). Decouples HTTP services and state producers (`resource`, `moderation-search`, `worker-file-check`) from asynchronous workers (`worker-file-check`, `worker-notification`) with at-least-once delivery, broker-level `MsgID` deduplication, and poison-message isolation.

**Architectural & Contradiction Reconciliation**:
- **Canonical event package (`services/pkg/events/*`)**: Supersedes the deprecated `services/pkg/nats/client.go` stub (`services/pkg/go.mod.md`, `blueprint/CHECKLIST.md`) and legacy `UPLOAD_EVENTS` / `NOTIFICATION_EVENTS` push streams (`infra/nats/jetstream.conf.md`).
- **Single unified stream (`NUSTVERSE_EVENTS`, `LimitsPolicy`)**: Uses `Subjects: ["nustverse.>"]` with `LimitsPolicy` and durable pull consumers (`"worker-file-check"` on `nustverse.resource.check_requested`; `"worker-notification"` on `nustverse.resource.status_changed`) so replicas share work safely and KEDA JetStream scalers (`infra/k8s/keda-and-hpa.yml`) observe accurate `num_pending` lag per worker group.
- **Exact `event_outbox` trigger alignment (`supabase/migrations/20261125000600_create_notifications.sql`)**: Payload structs (`ResourceStatusChangedPayload`, `ResourceCheckRequestedPayload`) mirror `app_private.enqueue_workflow_event()` JSON keys (`from`, `to`, `uploader_id`, `offering_id`, `revision_id` for `resource.status_changed`; `revision_id` for `resource.check_requested`).

## Imports
- `context`
- `encoding/json`
- `errors`
- `fmt`
- `log/slog`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/nats-io/nats.go`
- `github.com/nats-io/nats.go/jetstream`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
```go
package events

const (
	TopicResourceStatusChanged  = "resource.status_changed"
	TopicResourceCheckRequested = "resource.check_requested"
)

type EventEnvelope struct {
	EventID   uuid.UUID       `json:"event_id"`
	Topic     string          `json:"topic"`
	EntityID  uuid.UUID       `json:"entity_id"`
	Payload   json.RawMessage `json:"payload"`
	CreatedAt time.Time       `json:"created_at"`
}

type ResourceStatusChangedPayload struct {
	From       string     `json:"from"`
	To         string     `json:"to"`
	UploaderID uuid.UUID  `json:"uploader_id"`
	OfferingID *uuid.UUID `json:"offering_id,omitempty"`
	RevisionID *uuid.UUID `json:"revision_id,omitempty"`
}

type ResourceCheckRequestedPayload struct {
	RevisionID uuid.UUID `json:"revision_id"`
}

type ConsumerConfig struct {
	DurableName   string
	FilterSubject string
	AckWait       time.Duration
	MaxDeliver    int
	MaxAckPending int
	FetchBatch    int
	FetchMaxWait  time.Duration
}

type Publisher interface {
	Publish(ctx context.Context, env EventEnvelope) error
}

type Client struct {
	conn   *nats.Conn
	js     jetstream.JetStream
	cfg    config.NATSConfig
	logger *slog.Logger
}

var (
	ErrInvalidTopic  = errors.New("invalid event topic")
	ErrPoisonMessage = errors.New("unrecoverable event payload")
)

func NewClient(ctx context.Context, cfg config.NATSConfig, logger *slog.Logger) (*Client, error)
func (c *Client) Close()
func (c *Client) Ping(ctx context.Context) error
func (c *Client) EnsureStream(ctx context.Context) (jetstream.Stream, error)
func (c *Client) SubjectForTopic(topic string) (string, error)
func (c *Client) Publish(ctx context.Context, env EventEnvelope) error
func (c *Client) EnsurePullConsumer(ctx context.Context, cfg ConsumerConfig) (jetstream.Consumer, error)
func (c *Client) ConsumeLoop(ctx context.Context, consumer jetstream.Consumer, cfg ConsumerConfig, handler func(context.Context, EventEnvelope) error) error
```

Internal helpers & defaults:
```go
const (
	defaultStreamMaxAge     = 7 * 24 * time.Hour
	defaultDedupWindow      = 2 * time.Minute
	defaultConsumerAckWait  = 30 * time.Second
	defaultMaxDeliver       = 5
	defaultMaxAckPending    = 32
	defaultFetchBatch       = 16
	defaultFetchMaxWait     = 5 * time.Second
	defaultAckTimeout       = 2 * time.Second
)

func normalizeConsumerConfig(cfg ConsumerConfig) (ConsumerConfig, error)
func nakDelayForDelivery(numDelivered uint64) time.Duration
```

## Connections to Other Files
- Configured via `config.NATSConfig` from `services/pkg/config/config.go` (`NATS_URL`, `NATS_STREAM_NAME`, `NATS_SUBJECT_PREFIX`, `NATS_CONNECT_TIMEOUT`).
- Implements `Publisher` consumed by `services/pkg/events/outbox.go` (`OutboxRelay`) in `services/resource/cmd/server/main.go`, `services/moderation-search/cmd/server/main.go`, and `services/worker-file-check/cmd/worker/main.go`.
- `Ping` implements `telemetry.Pinger` for `/readyz` in `services/pkg/telemetry/health.go` (used by `resource`, `moderation-search`, `worker-file-check`, and `worker-notification`).
- Pull consumer used by:
  - `services/worker-file-check/internal/consumer/job_runner.go` (`DurableName: "worker-file-check"`, `FilterSubject: "nustverse.resource.check_requested"`)
  - `services/worker-notification/internal/consumer/event_handler.go` (`DurableName: "worker-notification"`, `FilterSubject: "nustverse.resource.status_changed"`).
- Stream/consumer names and retention align with `infra/nats/jetstream.conf` (`infra/nats/nats.conf`) and KEDA scalers in `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
*(Shared NATS JetStream library — exposes no HTTP routes directly.)*

- **Connection & Stream Setup (`NewClient`, `EnsureStream`, `Close`, `Ping`)**:
  - Validates `cfg.URL != ""`; normalizes `StreamName` (default `"NUSTVERSE_EVENTS"`), `SubjectPrefix` (default `"nustverse"`, trimmed of trailing `.`), and `ConnectTimeout` (default `5s`).
  - Connects via `nats.Connect` with `nats.Name("nustverse")`, `nats.MaxReconnects(-1)`, `nats.ReconnectWait(time.Second)`, `nats.Timeout(cfg.ConnectTimeout)`, and structured `slog` disconnect/reconnect handlers (never logging credentials or token URLs per `SEC8`).
  - Initializes `jetstream.New(conn)`.
  - `EnsureStream`: calls `c.js.CreateOrUpdateStream` for `Name: cfg.StreamName`, `Subjects: []string{prefix + ".>"}` (`nustverse.>`), `Retention: jetstream.LimitsPolicy`, `Storage: jetstream.FileStorage`, `Discard: jetstream.DiscardOld`, `MaxAge: 7 * 24 * time.Hour`, and `Duplicates: 2 * time.Minute` (`MsgID` deduplication window matching `infra/nats/jetstream.conf`).
  - `Ping`: verifies `c.conn.Status() == nats.CONNECTED` and calls `c.js.Stream(pingCtx, c.cfg.StreamName)` with bounded timeout (`2s` if caller `ctx` has no shorter deadline) to confirm JetStream availability.
  - `Close`: drains/closes `c.conn` safely (`if c != nil && c.conn != nil { c.conn.Close() }`).
- **Topic & Subject Validation (`SubjectForTopic`)**:
  - Trims whitespace and rejects empty topics, topics containing spaces/tabs/newlines, NATS wildcards (`*`, `>`), leading/trailing `.`, or empty dot-segments (`..`) with `ErrInvalidTopic`.
  - Returns `c.cfg.SubjectPrefix + "." + topic` (e.g., `"nustverse.resource.check_requested"`).
- **Deduplicated Publishing (`Publish`)**:
  - Validates `env.EventID != uuid.Nil` and resolves `subject, err := c.SubjectForTopic(env.Topic)`.
  - Marshals `env` to JSON and calls `c.js.Publish(ctx, subject, data, jetstream.WithMsgID(env.EventID.String()))`, guaranteeing broker-level deduplication within `Duplicates` (`2m`) when `OutboxRelay` retries after an interrupted DB commit.
- **Durable Pull Consumption (`EnsurePullConsumer`, `ConsumeLoop`)**:
  - `EnsurePullConsumer`: validates `cfg.DurableName != ""` and `cfg.FilterSubject != ""`, applies defaults (`AckWait: 30s`, `MaxDeliver: 5`, `MaxAckPending: 32`, `FetchBatch: 16`, `FetchMaxWait: 5s`), and calls `c.js.CreateOrUpdateConsumer(ctx, c.cfg.StreamName, jetstream.ConsumerConfig{Durable, FilterSubject, AckPolicy: jetstream.AckExplicitPolicy, AckWait, MaxDeliver, MaxAckPending, DeliverPolicy: jetstream.DeliverAllPolicy})`.
  - `ConsumeLoop`:
    - Loops until `ctx.Done()` fires.
    - Fetches batches via `consumer.Fetch(cfg.FetchBatch, jetstream.FetchMaxWait(cfg.FetchMaxWait))`.
    - Treats empty timeouts (`nats.ErrTimeout`) as normal idle cycles; exits cleanly returning `nil` when `ctx.Err() != nil`.
    - For each `jetstream.Msg`:
      1. Decodes `EventEnvelope` from `msg.Data()`; on JSON error or `env.EventID == uuid.Nil`, calls `msg.Term(jetstream.TermCtx(ackCtx))` (`ackCtx` bounded `2s` via `context.WithoutCancel(ctx)`) and continues.
      2. Calls `handler(msgCtx, env)` with `msgCtx` bounded by `min(ctx, cfg.AckWait)`.
      3. Outcome handling:
         - `nil` -> `msg.Ack(jetstream.AckCtx(ackCtx))`
         - `errors.Is(err, ErrPoisonMessage)` -> `msg.Term(jetstream.TermCtx(ackCtx))` (prevents infinite redelivery of corrupt payloads)
         - Transient error -> computes bounded backoff from `msg.Metadata()` `NumDelivered` (`5s`, `15s`, `45s`, `120s`) and calls `msg.NakWithDelay(delay)`.
    - Returns `nil` cleanly when `ctx.Done()` closes after finishing active batch messages.

## DB Tables & Columns Touched
- None directly; `EventEnvelope` and payload structs mirror `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) and `app_private.enqueue_workflow_event()` in `supabase/migrations/20261125000600_create_notifications.sql`.

## Error Handling
- Distinguishes permanent payload corruption (`ErrPoisonMessage` / malformed JSON -> `msg.Term()`) from transient downstream errors (`msg.NakWithDelay`) so temporary DB, SMTP, or ClamAV outages retry up to `MaxDeliver` without dropping valid events (`NOTF6`, `REL3`).
- Rejects wildcard or malformed topics (`ErrInvalidTopic`) prior to broker publish.
- `Ping` and `NewClient` sanitize error context without exposing NATS user/pass/token credentials (`SEC8`).

## Config / Env Vars
- Consumes `config.NATSConfig` (`services/pkg/config/config.go`, `infra/.env.example`):
  - `NATS_URL` (required for services/workers using events; e.g., `nats://nats:4222`)
  - `NATS_STREAM_NAME` (default `"NUSTVERSE_EVENTS"`)
  - `NATS_SUBJECT_PREFIX` (default `"nustverse"`)
  - `NATS_CONNECT_TIMEOUT` (default `5s`).

## Test Notes
- Unit tests (`nats_test.go`):
  - `SubjectForTopic` rejects `""`, `"resource.*"`, `"resource.>"`, `"resource..changed"`, `".resource"`, and `"resource changed"`; accepts `"resource.check_requested"` -> `"nustverse.resource.check_requested"`.
  - `EventEnvelope` + `ResourceStatusChangedPayload` and `ResourceCheckRequestedPayload` JSON round-trip matches `app_private.enqueue_workflow_event()` (`from`, `to`, `uploader_id`, `offering_id`, `revision_id` and `revision_id` including nullable fields).
  - `ConsumeLoop` unit test with mock `jetstream.Msg` verifies `nil` calls `Ack()`, `ErrPoisonMessage` or invalid JSON calls `Term()`, transient error calls `NakWithDelay()`, and cancelling `ctx` exits `nil` after finishing in-flight messages.
- Integration test (disposable NATS JetStream server in CI):
  - Duplicate `Publish` calls with identical `EventID` are deduplicated by `NUSTVERSE_EVENTS`; two concurrent pull consumers sharing `DurableName` process each message exactly once.
