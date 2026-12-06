// Package events implements the at-least-once worker event transport and durable relay.
package events

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/nustverse/nustverse/services/pkg/config"
)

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
	DurableName, FilterSubject            string
	AckWait                               time.Duration
	MaxDeliver, MaxAckPending, FetchBatch int
	FetchMaxWait                          time.Duration
}
type Publisher interface {
	Publish(context.Context, EventEnvelope) error
}
type Client struct {
	conn   *nats.Conn
	js     jetstream.JetStream
	cfg    config.NATSConfig
	logger *slog.Logger
}

var ErrInvalidTopic = errors.New("invalid event topic")
var ErrPoisonMessage = errors.New("unrecoverable event payload")

const (
	defaultStreamMaxAge    = 7 * 24 * time.Hour
	defaultDedupWindow     = 2 * time.Minute
	defaultConsumerAckWait = 30 * time.Second
	defaultMaxDeliver      = 5
	defaultMaxAckPending   = 32
	defaultFetchBatch      = 16
	defaultFetchMaxWait    = 5 * time.Second
	defaultAckTimeout      = 2 * time.Second
)

func validTopic(topic string) bool {
	return topic != "" && !strings.HasPrefix(topic, ".") && !strings.HasSuffix(topic, ".") && !strings.Contains(topic, "..") && !strings.ContainsAny(topic, "*>") && !strings.ContainsFunc(topic, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) })
}
func NewClient(ctx context.Context, cfg config.NATSConfig, logger *slog.Logger) (*Client, error) {
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if cfg.URL == "" {
		return nil, errors.New("NATS_URL is required")
	}
	if cfg.StreamName == "" {
		cfg.StreamName = "NUSTVERSE_EVENTS"
	}
	cfg.SubjectPrefix = strings.TrimRight(strings.TrimSpace(cfg.SubjectPrefix), ".")
	if cfg.SubjectPrefix == "" {
		cfg.SubjectPrefix = "nustverse"
	}
	if !validTopic(cfg.SubjectPrefix) || !validTopic(cfg.StreamName) || strings.ContainsAny(cfg.StreamName, "./\\") {
		return nil, errors.New("invalid NATS namespace")
	}
	if cfg.ConnectTimeout <= 0 {
		cfg.ConnectTimeout = 5 * time.Second
	}
	if logger == nil {
		logger = slog.Default()
	}
	timeout := cfg.ConnectTimeout
	if deadline, ok := ctx.Deadline(); ok {
		timeout = min(timeout, time.Until(deadline))
	}
	if timeout <= 0 {
		return nil, context.DeadlineExceeded
	}
	conn, err := nats.Connect(cfg.URL, nats.Name("nustverse"), nats.MaxReconnects(-1), nats.ReconnectWait(time.Second), nats.Timeout(timeout), nats.DisconnectErrHandler(func(_ *nats.Conn, _ error) { logger.Warn("NATS disconnected") }), nats.ReconnectHandler(func(_ *nats.Conn) { logger.Info("NATS reconnected") }), nats.ErrorHandler(func(_ *nats.Conn, _ *nats.Subscription, _ error) { logger.Warn("NATS asynchronous error") }))
	if err != nil {
		return nil, errors.New("NATS connection failed")
	}
	js, err := jetstream.New(conn)
	if err != nil {
		conn.Close()
		return nil, errors.New("JetStream initialization failed")
	}
	if ctx.Err() != nil {
		conn.Close()
		return nil, ctx.Err()
	}
	return &Client{conn: conn, js: js, cfg: cfg, logger: logger}, nil
}
func (c *Client) Close() {
	if c != nil && c.conn != nil {
		c.conn.Close()
	}
}
func (c *Client) Ping(ctx context.Context) error {
	if c.conn == nil || c.conn.Status() != nats.CONNECTED {
		return errors.New("NATS unavailable")
	}
	bounded, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if _, err := c.js.Stream(bounded, c.cfg.StreamName); err != nil {
		return errors.New("JetStream unavailable")
	}
	return nil
}
func (c *Client) EnsureStream(ctx context.Context) (jetstream.Stream, error) {
	s, err := c.js.CreateOrUpdateStream(ctx, jetstream.StreamConfig{Name: c.cfg.StreamName, Subjects: []string{c.cfg.SubjectPrefix + ".>"}, Retention: jetstream.LimitsPolicy, Storage: jetstream.FileStorage, Discard: jetstream.DiscardNew, MaxAge: defaultStreamMaxAge, MaxBytes: 256 << 20, Duplicates: defaultDedupWindow})
	if err != nil {
		return nil, errors.New("JetStream stream provisioning failed")
	}
	return s, nil
}
func (c *Client) SubjectForTopic(topic string) (string, error) {
	topic = strings.TrimSpace(topic)
	if !validTopic(topic) {
		return "", ErrInvalidTopic
	}
	return c.cfg.SubjectPrefix + "." + topic, nil
}
func (c *Client) Publish(ctx context.Context, env EventEnvelope) error {
	if env.EventID == uuid.Nil {
		return errors.New("event_id is required")
	}
	subject, err := c.SubjectForTopic(env.Topic)
	if err != nil {
		return err
	}
	data, err := json.Marshal(env)
	if err != nil {
		return errors.New("invalid event envelope")
	}
	if _, err = c.js.Publish(ctx, subject, data, jetstream.WithMsgID(env.EventID.String())); err != nil {
		return errors.New("event publish failed")
	}
	return nil
}
func normalizeConsumerConfig(cfg ConsumerConfig) (ConsumerConfig, error) {
	if cfg.DurableName == "" || strings.ContainsAny(cfg.DurableName, ".*>/\\") || strings.ContainsFunc(cfg.DurableName, unicode.IsSpace) || !validTopic(cfg.FilterSubject) {
		return cfg, errors.New("invalid consumer name or filter subject")
	}
	if cfg.AckWait < 0 || cfg.MaxDeliver < 0 || cfg.MaxAckPending < 0 || cfg.FetchBatch < 0 || cfg.FetchMaxWait < 0 {
		return cfg, errors.New("invalid consumer limits")
	}
	if cfg.AckWait == 0 {
		cfg.AckWait = defaultConsumerAckWait
	}
	if cfg.MaxDeliver == 0 {
		cfg.MaxDeliver = defaultMaxDeliver
	}
	if cfg.MaxAckPending == 0 {
		cfg.MaxAckPending = defaultMaxAckPending
	}
	if cfg.FetchBatch == 0 {
		cfg.FetchBatch = defaultFetchBatch
	}
	if cfg.FetchMaxWait == 0 {
		cfg.FetchMaxWait = defaultFetchMaxWait
	}
	return cfg, nil
}
func (c *Client) EnsurePullConsumer(ctx context.Context, cfg ConsumerConfig) (jetstream.Consumer, error) {
	cfg, err := normalizeConsumerConfig(cfg)
	if err != nil {
		return nil, err
	}
	consumer, err := c.js.CreateOrUpdateConsumer(ctx, c.cfg.StreamName, jetstream.ConsumerConfig{Durable: cfg.DurableName, FilterSubject: cfg.FilterSubject, AckPolicy: jetstream.AckExplicitPolicy, AckWait: cfg.AckWait, MaxDeliver: cfg.MaxDeliver, MaxAckPending: cfg.MaxAckPending, DeliverPolicy: jetstream.DeliverAllPolicy})
	if err != nil {
		return nil, errors.New("JetStream consumer provisioning failed")
	}
	return consumer, nil
}
func nakDelayForDelivery(n uint64) time.Duration {
	switch n {
	case 0, 1:
		return 5 * time.Second
	case 2:
		return 15 * time.Second
	case 3:
		return 45 * time.Second
	default:
		return 120 * time.Second
	}
}
func (c *Client) handleMessage(ctx context.Context, msg jetstream.Msg, cfg ConsumerConfig, handler func(context.Context, EventEnvelope) error) error {
	var env EventEnvelope
	if err := json.Unmarshal(msg.Data(), &env); err != nil || env.EventID == uuid.Nil {
		return msg.Term()
	}
	if _, err := c.SubjectForTopic(env.Topic); err != nil {
		return msg.Term()
	}
	if msg.Subject() != c.cfg.SubjectPrefix+"."+strings.TrimSpace(env.Topic) {
		return msg.Term()
	}
	bounded, cancel := context.WithTimeout(ctx, cfg.AckWait)
	err := handler(bounded, env)
	cancel()
	if err == nil {
		ack, cancel := context.WithTimeout(context.WithoutCancel(ctx), defaultAckTimeout)
		defer cancel()
		return msg.DoubleAck(ack)
	}
	if errors.Is(err, ErrPoisonMessage) {
		return msg.Term()
	}
	var delivered uint64 = 1
	if metadata, e := msg.Metadata(); e == nil {
		delivered = metadata.NumDelivered
	}
	return msg.NakWithDelay(nakDelayForDelivery(delivered))
}
func (c *Client) ConsumeLoop(ctx context.Context, consumer jetstream.Consumer, cfg ConsumerConfig, handler func(context.Context, EventEnvelope) error) error {
	cfg, err := normalizeConsumerConfig(cfg)
	if err != nil {
		return err
	}
	if handler == nil {
		return errors.New("event handler is required")
	}
	for ctx.Err() == nil {
		// Fetch cannot accept a context in this SDK. Cap idle waits for prompt shutdown.
		batch, err := consumer.Fetch(cfg.FetchBatch, jetstream.FetchMaxWait(min(cfg.FetchMaxWait, 250*time.Millisecond)))
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			if errors.Is(err, nats.ErrTimeout) {
				continue
			}
			return errors.New("event fetch failed")
		}
		for msg := range batch.Messages() {
			if ctx.Err() != nil {
				continue
			}
			if err = c.handleMessage(ctx, msg, cfg, handler); err != nil {
				if c.logger != nil {
					c.logger.Warn("event acknowledgment failed")
				}
			}
		}
		if err = batch.Error(); err != nil && !errors.Is(err, nats.ErrTimeout) && ctx.Err() == nil {
			return errors.New("event batch failed")
		}
	}
	return nil
}

// ObserveSettings subscribes to the durably published settings-change signal.
// Each replica listens independently and refreshes its next policy snapshot.
func (c *Client) ObserveSettings(ctx context.Context, invalidate func()) error {
	subject, err := c.SubjectForTopic("settings.changed")
	if err != nil {
		return err
	}
	if _, err = c.conn.Subscribe(subject, func(*nats.Msg) { invalidate() }); err != nil {
		return err
	}
	return c.conn.FlushWithContext(ctx)
}
