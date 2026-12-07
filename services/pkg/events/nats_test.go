package events

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/nustverse/nustverse/services/pkg/config"
)

type fakeMsg struct {
	jetstream.Msg
	data          []byte
	subject       string
	acked, termed bool
	delay         time.Duration
	delivery      uint64
}

func (m *fakeMsg) Data() []byte    { return m.data }
func (m *fakeMsg) Subject() string { return m.subject }
func (m *fakeMsg) DoubleAck(ctx context.Context) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	m.acked = true
	return nil
}
func (m *fakeMsg) Term() error                        { m.termed = true; return nil }
func (m *fakeMsg) NakWithDelay(d time.Duration) error { m.delay = d; return nil }
func (m *fakeMsg) Metadata() (*jetstream.MsgMetadata, error) {
	return &jetstream.MsgMetadata{NumDelivered: m.delivery}, nil
}

type fakeBatch struct {
	messages chan jetstream.Msg
	err      error
}

func (b fakeBatch) Messages() <-chan jetstream.Msg { return b.messages }
func (b fakeBatch) Error() error                   { return b.err }

type fakeConsumer struct {
	jetstream.Consumer
	fetch func() (jetstream.MessageBatch, error)
}

func (c fakeConsumer) Fetch(_ int, _ ...jetstream.FetchOpt) (jetstream.MessageBatch, error) {
	return c.fetch()
}
func TestTopicsAndEnvelope(t *testing.T) {
	c := &Client{cfg: config.NATSConfig{SubjectPrefix: "nustverse"}}
	for _, topic := range []string{"", "resource.*", "resource.>", "resource..changed", ".resource", "resource changed", "resource.\x00changed"} {
		if _, err := c.SubjectForTopic(topic); !errors.Is(err, ErrInvalidTopic) {
			t.Fatal(topic, err)
		}
	}
	subject, err := c.SubjectForTopic(" resource.check_requested ")
	if err != nil || subject != "nustverse.resource.check_requested" {
		t.Fatal(subject, err)
	}
	id := uuid.New()
	p := ResourceStatusChangedPayload{From: "processing", To: "pending_review", UploaderID: id, OfferingID: &id, RevisionID: &id}
	raw, _ := json.Marshal(p)
	e := EventEnvelope{EventID: id, Topic: TopicResourceStatusChanged, EntityID: uuid.New(), Payload: raw, CreatedAt: time.Now().UTC()}
	data, _ := json.Marshal(e)
	var decoded EventEnvelope
	if err = json.Unmarshal(data, &decoded); err != nil || decoded.EventID != id {
		t.Fatal(err)
	}
	var payload ResourceStatusChangedPayload
	if err = json.Unmarshal(decoded.Payload, &payload); err != nil || payload.From != p.From || *payload.RevisionID != id {
		t.Fatal(err)
	}
	if err = json.Unmarshal([]byte(`{"from":"draft","to":"processing","uploader_id":"`+id.String()+`","offering_id":null,"revision_id":null}`), &payload); err != nil || payload.RevisionID != nil {
		t.Fatal("null payload", err)
	}
	check := ResourceCheckRequestedPayload{RevisionID: id}
	raw, _ = json.Marshal(check)
	var checkDecoded ResourceCheckRequestedPayload
	_ = json.Unmarshal(raw, &checkDecoded)
	if checkDecoded != check {
		t.Fatal("check payload")
	}
}
func TestConsumptionOutcomesAndCancellation(t *testing.T) {
	for _, scenario := range []string{"success", "poison", "transient", "malformed", "nil_id", "wrong_subject", "cancel"} {
		t.Run(scenario, func(t *testing.T) {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			cfg := ConsumerConfig{DurableName: "test", FilterSubject: "nustverse.resource.check_requested"}
			data, _ := json.Marshal(EventEnvelope{EventID: uuid.New(), Topic: TopicResourceCheckRequested})
			if scenario == "malformed" {
				data = []byte("{")
			}
			if scenario == "nil_id" {
				data = []byte(`{}`)
			}
			m := &fakeMsg{data: data, subject: cfg.FilterSubject, delivery: 3}
			if scenario == "wrong_subject" {
				m.subject = "nustverse.other"
			}
			calls := 0
			consumer := fakeConsumer{fetch: func() (jetstream.MessageBatch, error) {
				ch := make(chan jetstream.Msg, 1)
				if calls == 0 {
					ch <- m
				} else {
					cancel()
				}
				calls++
				close(ch)
				return fakeBatch{messages: ch}, nil
			}}
			c := &Client{cfg: config.NATSConfig{SubjectPrefix: "nustverse"}}
			err := c.ConsumeLoop(ctx, consumer, cfg, func(context.Context, EventEnvelope) error {
				switch scenario {
				case "poison":
					return ErrPoisonMessage
				case "transient":
					return errors.New("retry")
				case "cancel":
					cancel()
				}
				return nil
			})
			if err != nil {
				t.Fatal(err)
			}
			switch scenario {
			case "success", "cancel":
				if !m.acked {
					t.Fatal("not acknowledged")
				}
			case "poison", "malformed", "nil_id", "wrong_subject":
				if !m.termed {
					t.Fatal("not terminated")
				}
			case "transient":
				if m.delay != 45*time.Second {
					t.Fatal(m.delay)
				}
			}
		})
	}
}
func TestConsumerDefaultsAndBackoff(t *testing.T) {
	cfg, err := normalizeConsumerConfig(ConsumerConfig{DurableName: "test", FilterSubject: "nustverse.resource.check_requested"})
	if err != nil || cfg.AckWait != 30*time.Second || cfg.FetchBatch != 16 {
		t.Fatal(cfg, err)
	}
	for _, bad := range []ConsumerConfig{{}, {DurableName: "bad.name", FilterSubject: "a"}, {DurableName: "test", FilterSubject: "a", MaxDeliver: -1}} {
		if _, err = normalizeConsumerConfig(bad); err == nil {
			t.Fatal("invalid config")
		}
	}
	for i, d := range []time.Duration{5, 5, 15, 45, 120, 120} {
		if nakDelayForDelivery(uint64(i)) != d*time.Second {
			t.Fatal(i)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err = NewClient(ctx, config.NATSConfig{}, nil); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if _, err = NewClient(context.Background(), config.NATSConfig{}, nil); err == nil {
		t.Fatal("missing URL")
	}
	if _, err = NewClient(context.Background(), config.NATSConfig{URL: "nats://127.0.0.1:1", SubjectPrefix: "bad.*"}, nil); err == nil {
		t.Fatal("invalid namespace")
	}
	c := &Client{}
	c.Close()
	if err = c.Ping(context.Background()); err == nil {
		t.Fatal("disconnected ping")
	}
	if err = c.Publish(context.Background(), EventEnvelope{}); err == nil {
		t.Fatal("nil id publish")
	}
}

// Local integration URLs are opt-in and must use a literal loopback address.
func localIntegrationURL(t *testing.T, key string) string {
	t.Helper()
	if os.Getenv("LOCAL_INTEGRATION") != "true" {
		t.Skip("disposable local integration is disabled")
	}
	raw := os.Getenv(key)
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal("invalid local integration URL")
	}
	if u.Fragment != "" {
		t.Fatal("integration URL cannot have a fragment")
	}
	if key == "PKG_TEST_DATABASE_URL" {
		if u.Scheme != "postgres" && u.Scheme != "postgresql" {
			t.Fatal("invalid database scheme")
		}
		for name, values := range u.Query() {
			if name != "sslmode" || len(values) != 1 || values[0] != "disable" {
				t.Fatal("integration URL options cannot override the loopback connection")
			}
		}
	} else if u.Scheme != "nats" {
		t.Fatal("invalid local NATS scheme")
	}
	ip := net.ParseIP(u.Hostname())
	if ip == nil || !ip.IsLoopback() {
		t.Fatal("integration requires a literal loopback address")
	}
	return raw
}
func TestLocalJetStreamDeduplicationAndRedelivery(t *testing.T) {
	raw := localIntegrationURL(t, "PKG_TEST_NATS_URL")
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	c, err := NewClient(ctx, config.NATSConfig{URL: raw, StreamName: "PKG_TEST_" + strings.ReplaceAll(uuid.NewString(), "-", ""), SubjectPrefix: "pkgtest_" + strings.ReplaceAll(uuid.NewString(), "-", "")}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	defer func() { _ = c.js.DeleteStream(context.Background(), c.cfg.StreamName) }()
	if _, err = c.EnsureStream(ctx); err != nil {
		t.Fatal(err)
	}
	if err = c.Ping(ctx); err != nil {
		t.Fatal(err)
	}
	cfg := ConsumerConfig{DurableName: "pkg-test", FilterSubject: c.cfg.SubjectPrefix + ".resource.check_requested", AckWait: time.Second, FetchBatch: 1, FetchMaxWait: 250 * time.Millisecond}
	consumer, err := c.EnsurePullConsumer(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	env := EventEnvelope{EventID: uuid.New(), Topic: TopicResourceCheckRequested, EntityID: uuid.New(), Payload: json.RawMessage(`{"revision_id":"` + uuid.NewString() + `"}`), CreatedAt: time.Now().UTC()}
	for range 2 {
		if err = c.Publish(ctx, env); err != nil {
			t.Fatal(err)
		}
	}
	stream, err := c.js.Stream(ctx, c.cfg.StreamName)
	if err != nil {
		t.Fatal(err)
	}
	info, err := stream.Info(ctx)
	if err != nil || info.State.Msgs != 1 {
		t.Fatal("deduplication", err)
	}
	// Two subscriptions share one durable. An unacked delivery is recovered by its peer.
	peer, err := c.EnsurePullConsumer(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	first, err := consumer.Fetch(1, jetstream.FetchMaxWait(time.Second))
	if err != nil {
		t.Fatal(err)
	}
	for msg := range first.Messages() {
		if string(msg.Data()) == "" {
			t.Fatal("empty event")
		}
	}
	if err = first.Error(); err != nil {
		t.Fatal(err)
	}
	retried, err := peer.Fetch(1, jetstream.FetchMaxWait(2*time.Second))
	if err != nil {
		t.Fatal(err)
	}
	deliveries := 0
	for msg := range retried.Messages() {
		metadata, e := msg.Metadata()
		if e != nil || metadata.NumDelivered < 2 {
			t.Fatal("not redelivered")
		}
		if err = msg.DoubleAck(ctx); err != nil {
			t.Fatal(err)
		}
		deliveries++
	}
	if err = retried.Error(); err != nil || deliveries != 1 {
		t.Fatal("missing redelivery", err)
	}
	loopCtx, stop := context.WithCancel(ctx)
	stop()
	if err = c.ConsumeLoop(loopCtx, consumer, cfg, func(context.Context, EventEnvelope) error { return nil }); err != nil {
		t.Fatal(err)
	}
}

func TestLocalSettingsSignal(t *testing.T) {
	raw := localIntegrationURL(t, "PKG_TEST_NATS_URL")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	prefix := "pkgtest_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	cfg := config.NATSConfig{URL: raw, StreamName: strings.ToUpper(prefix), SubjectPrefix: prefix}
	publisher, err := NewClient(ctx, cfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer publisher.Close()
	if _, err = publisher.EnsureStream(ctx); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = publisher.js.DeleteStream(context.Background(), cfg.StreamName) }()
	peer, err := NewClient(ctx, cfg, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer peer.Close()
	signals := make(chan struct{}, 1)
	if err = peer.ObserveSettings(ctx, func() { signals <- struct{}{} }); err != nil {
		t.Fatal(err)
	}
	err = publisher.Publish(ctx, EventEnvelope{EventID: uuid.New(), EntityID: uuid.New(),
		Topic: "settings.changed", Payload: json.RawMessage(`{"key":"checks.attempts"}`), CreatedAt: time.Now()})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-signals:
	case <-ctx.Done():
		t.Fatal("settings subscriber missed JetStream publish")
	}
}
