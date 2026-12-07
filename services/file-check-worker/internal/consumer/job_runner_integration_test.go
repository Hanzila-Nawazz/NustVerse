//go:build integration

package consumer

import (
	"context"
	"encoding/json"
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

func TestJetStreamFileIntakeWithCustomPrefix(t *testing.T) {
	broker := localBroker(t)
	runner, repo, _ := setup(t)
	repo.passedCh = make(chan struct{}, 1)
	runner.nats = broker
	repo.job.ContentKind = "link"
	repo.job.Files = nil
	link := "https://example.test/paper"
	repo.job.LinkURL = &link
	payload, _ := json.Marshal(events.ResourceCheckRequestedPayload{RevisionID: repo.job.RevisionID})
	if e := broker.Publish(context.Background(), events.EventEnvelope{EventID: uuid.New(), EntityID: repo.job.JobID, Topic: events.TopicResourceCheckRequested, Payload: payload}); e != nil {
		t.Fatal(e)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- runner.Run(ctx) }()
	select {
	case <-repo.passedCh:
	case e := <-done:
		t.Fatalf("consumer stopped: %v", e)
	case <-time.After(5 * time.Second):
		t.Fatal("NATS job not processed")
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
	if repo.passed == nil {
		t.Fatal("no persisted outcome")
	}
}
