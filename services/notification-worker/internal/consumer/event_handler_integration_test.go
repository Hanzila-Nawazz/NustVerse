//go:build integration

package consumer

import (
	"context"
	"net"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/nustverse/nustverse/services/pkg/config"
	"github.com/nustverse/nustverse/services/pkg/events"
)

func localBroker(t *testing.T) *events.Client {
	t.Helper()
	raw := os.Getenv("WORKER_TEST_NATS_URL")
	u, e := url.Parse(raw)
	if e != nil || os.Getenv("LOCAL_INTEGRATION") != "true" {
		t.Fatal("explicit local NATS required")
	}
	ip := net.ParseIP(u.Hostname())
	if ip == nil || !ip.IsLoopback() {
		t.Fatal("remote NATS refused")
	}
	id := strings.ReplaceAll(uuid.NewString(), "-", "")
	client, e := events.NewClient(context.Background(), config.NATSConfig{URL: raw, StreamName: "WORKER_" + id, SubjectPrefix: "synthetic." + id}, nil)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(client.Close)
	if _, e = client.EnsureStream(context.Background()); e != nil {
		t.Fatal(e)
	}
	return client
}

func TestJetStreamNotificationIntakeWithCustomPrefix(t *testing.T) {
	broker := localBroker(t)
	repo, mail, _ := fixture()
	repo.res.Status = "published"
	repo.inboxCh = make(chan struct{}, 2)
	handler := NewEventHandler(repo, mail, broker, HandlerConfig{}, nil)
	cfg, e := handler.buildConsumerConfig()
	if e != nil || !strings.HasPrefix(cfg.FilterSubject, "synthetic.") {
		t.Fatal(cfg, e)
	}
	env := event(repo, "published")
	env.CreatedAt = time.Now()
	if e = broker.Publish(context.Background(), env); e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- handler.Run(ctx) }()
	select {
	case <-repo.inboxCh:
	case e := <-done:
		t.Fatalf("consumer stopped: %v", e)
	case <-time.After(5 * time.Second):
		t.Fatal("NATS notification not processed")
	}
	cancel()
	select {
	case e := <-done:
		if e != nil {
			t.Fatal(e)
		}
	case <-time.After(time.Second):
		t.Fatal("consumer shutdown hung")
	}
	if len(repo.inbox["resource_published"]) != 1 {
		t.Fatal("inbox not persisted")
	}
}
