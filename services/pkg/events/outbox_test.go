package events

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/nustverse/nustverse/services/pkg/db"
	"io"
	"log/slog"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/nustverse/nustverse/services/pkg/config"
)

type fakeRows struct {
	pgx.Rows
	rows   []outboxRow
	at     int
	closed bool
	err    error
}

func (r *fakeRows) Next() bool {
	if r.at >= len(r.rows) {
		return false
	}
	r.at++
	return true
}
func (r *fakeRows) Scan(dest ...any) error {
	row := r.rows[r.at-1]
	*dest[0].(*uuid.UUID) = row.ID
	*dest[1].(*string) = row.Topic
	*dest[2].(*uuid.UUID) = row.EntityID
	*dest[3].(*json.RawMessage) = row.Payload
	*dest[4].(*time.Time) = row.CreatedAt
	return nil
}
func (r *fakeRows) Close()     { r.closed = true }
func (r *fakeRows) Err() error { return r.err }

type countRow int64

func (r countRow) Scan(dest ...any) error { *dest[0].(*int64) = int64(r); return nil }

type outboxTx struct {
	pgx.Tx
	rows                *fakeRows
	updated             []uuid.UUID
	queryErr, updateErr error
	count               int64
}

func (tx *outboxTx) Query(_ context.Context, sql string, args ...any) (pgx.Rows, error) {
	if !strings.Contains(sql, "FOR UPDATE SKIP LOCKED") || args[0].(int) < 1 {
		return nil, fmt.Errorf("invalid claim query")
	}
	return tx.rows, tx.queryErr
}
func (tx *outboxTx) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	if ctx.Err() != nil {
		return pgconn.CommandTag{}, ctx.Err()
	}
	if !tx.rows.closed {
		return pgconn.CommandTag{}, errors.New("rows left open")
	}
	if !strings.Contains(sql, "delivered_at = now()") {
		return pgconn.CommandTag{}, errors.New("invalid update")
	}
	tx.updated = append(tx.updated, args[0].([]uuid.UUID)...)
	return pgconn.NewCommandTag("UPDATE 1"), tx.updateErr
}
func (tx *outboxTx) QueryRow(context.Context, string, ...any) pgx.Row { return countRow(tx.count) }

type outboxFake struct {
	tx        *outboxTx
	commitErr error
	calls     int
	onCall    func(int)
}

func (s *outboxFake) WithTx(_ context.Context, fn func(pgx.Tx) error) error {
	s.calls++
	if s.onCall != nil {
		s.onCall(s.calls)
	}
	if err := fn(s.tx); err != nil {
		return err
	}
	return s.commitErr
}
func (s *outboxFake) WithReadTx(ctx context.Context, fn func(pgx.Tx) error) error {
	return s.WithTx(ctx, fn)
}

type publisherFunc func(context.Context, EventEnvelope) error

func (f publisherFunc) Publish(ctx context.Context, env EventEnvelope) error { return f(ctx, env) }
func testRelay(t *testing.T, n int) (*OutboxRelay, *outboxFake) {
	t.Helper()
	rows := &fakeRows{}
	for range n {
		rows.rows = append(rows.rows, outboxRow{ID: uuid.New(), Topic: TopicResourceCheckRequested, EntityID: uuid.New(), Payload: json.RawMessage(`{}`), CreatedAt: time.Now()})
	}
	fake := &outboxFake{tx: &outboxTx{rows: rows, count: int64(n)}}
	r := NewOutboxRelay(nil, publisherFunc(func(context.Context, EventEnvelope) error { return nil }), config.NATSConfig{}, slog.New(slog.NewTextHandler(io.Discard, nil)))
	r.pool = fake
	return r, fake
}
func TestRelayEmptyPartialAndCommitFailure(t *testing.T) {
	for _, scenario := range []string{"empty", "success", "partial", "commit", "update", "query", "rows", "cancel_after_publish"} {
		t.Run(scenario, func(t *testing.T) {
			n := 5
			if scenario == "empty" {
				n = 0
			}
			r, f := testRelay(t, n)
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			calls := 0
			failure := errors.New("publish interrupted")
			r.pub = publisherFunc(func(_ context.Context, env EventEnvelope) error {
				calls++
				if env.EventID == uuid.Nil || env.Topic != TopicResourceCheckRequested {
					t.Fatal("envelope")
				}
				if scenario == "partial" && calls == 3 {
					return failure
				}
				if scenario == "cancel_after_publish" {
					cancel()
				}
				return nil
			})
			switch scenario {
			case "commit":
				f.commitErr = failure
			case "update":
				f.tx.updateErr = failure
			case "query":
				f.tx.queryErr = failure
			case "rows":
				f.tx.rows.err = failure
			}
			processed, err := r.RelayOnce(ctx)
			switch scenario {
			case "empty":
				if processed != 0 || err != nil || len(f.tx.updated) != 0 {
					t.Fatal(processed, err)
				}
			case "cancel_after_publish":
				if processed != 1 || !errors.Is(err, context.Canceled) || len(f.tx.updated) != 1 {
					t.Fatal(processed, err)
				}
			case "success":
				if processed != 5 || err != nil || len(f.tx.updated) != 5 {
					t.Fatal(processed, err)
				}
			case "partial":
				if processed != 2 || !errors.Is(err, failure) || len(f.tx.updated) != 2 {
					t.Fatal(processed, err)
				}
			default:
				if processed != 0 || err == nil {
					t.Fatal(processed, err)
				}
			}
		})
	}
}
func TestRelayRunDrainsAndCancels(t *testing.T) {
	r, f := testRelay(t, 1)
	r.batchSize = 1
	r.pollInterval = time.Hour
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	f.onCall = func(n int) {
		if n == 2 {
			cancel()
		}
	}
	done := make(chan error, 1)
	go func() { done <- r.Run(ctx) }()
	select {
	case err := <-done:
		if err != nil || f.calls != 2 {
			t.Fatal(err, f.calls)
		}
	case <-time.After(time.Second):
		t.Fatal("full batch did not repoll")
	}
	r, f = testRelay(t, 0)
	f.tx.queryErr = errors.New("transient")
	ctx, cancel = context.WithCancel(context.Background())
	r.pollInterval = time.Millisecond
	f.onCall = func(n int) {
		if n == 3 {
			cancel()
		}
	}
	if err := r.Run(ctx); err != nil || f.calls != 3 {
		t.Fatal(err, f.calls)
	}
	cancel()
	count, err := r.PendingCount(context.Background())
	if err != nil || count != 0 {
		t.Fatal(count, err)
	}
}
func TestRelayBackoffAndDefaults(t *testing.T) {
	r := NewOutboxRelay(nil, nil, config.NATSConfig{OutboxBatchSize: 9999}, nil)
	if r.batchSize != 500 || r.pollInterval != 500*time.Millisecond {
		t.Fatal("defaults")
	}
	wait := time.Duration(0)
	for range 30 {
		wait = nextBackoff(wait, time.Second)
		if wait > 10*time.Second {
			t.Fatal(wait)
		}
	}
	if wait != 10*time.Second {
		t.Fatal(wait)
	}
	if nextBackoff(0, 0) != defaultOutboxPollInterval {
		t.Fatal("zero base")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if n, err := r.RelayOnce(ctx); n != 0 || !errors.Is(err, context.Canceled) {
		t.Fatal(n, err)
	}
}

func TestLocalOutboxConcurrentClaimsAndPartialCommit(t *testing.T) {
	raw := localIntegrationURL(t, "PKG_TEST_DATABASE_URL")
	fixtureURL, _ := url.Parse(raw)
	if fixtureURL.Path != "/pkg_test" {
		t.Fatal("integration requires the disposable pkg_test database")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	admin, err := pgx.Connect(ctx, raw)
	if err != nil {
		t.Fatal("local fixture connection failed")
	}
	defer admin.Close(context.Background())
	// Replay the exact standalone outbox table/index DDL from the immutable migration.
	migration, err := os.ReadFile("../../../supabase/migrations/20261125000600_create_notifications.sql")
	if err != nil {
		t.Fatal(err)
	}
	text := string(migration)
	start := strings.Index(text, "CREATE TABLE public.event_outbox (")
	if start < 0 {
		t.Fatal("outbox DDL missing")
	}
	end := strings.Index(text[start:], "CREATE TABLE public.notifications (")
	if end < 0 {
		t.Fatal("outbox DDL missing")
	}
	ddl := text[start : start+end]
	if _, err = admin.Exec(ctx, ddl+`ALTER TABLE public.event_outbox ENABLE ROW LEVEL SECURITY; CREATE ROLE pkg_relay LOGIN; CREATE ROLE pkg_denied LOGIN; GRANT USAGE ON SCHEMA public TO pkg_relay,pkg_denied; GRANT SELECT,UPDATE ON public.event_outbox TO pkg_relay; CREATE POLICY relay_test ON public.event_outbox TO pkg_relay USING (true) WITH CHECK (true);`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		conn, e := pgx.Connect(cleanup, raw)
		if e != nil {
			t.Error("fixture cleanup connection failed")
			return
		}
		defer conn.Close(cleanup)
		if _, e = conn.Exec(cleanup, `DROP TABLE public.event_outbox; DROP OWNED BY pkg_relay,pkg_denied; DROP ROLE pkg_relay,pkg_denied;`); e != nil {
			t.Error("fixture cleanup failed")
		}
	})
	u, _ := url.Parse(raw)
	u.User = url.User("pkg_relay")
	pool, err := db.NewPool(ctx, config.DatabaseConfig{URL: u.String(), MaxConns: 4, StatementTimeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	u.User = url.User("pkg_denied")
	denied, err := pgx.Connect(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	_, err = denied.Exec(ctx, `UPDATE public.event_outbox SET delivered_at=now()`)
	_ = denied.Close(ctx)
	var pe *pgconn.PgError
	if !errors.As(err, &pe) || pe.Code != "42501" {
		t.Fatal("ungranted write allowed")
	}
	for range 10 {
		if _, err = admin.Exec(ctx, `INSERT INTO public.event_outbox(topic,entity_id,payload) VALUES($1,$2,$3)`, TopicResourceCheckRequested, uuid.New(), json.RawMessage(`{}`)); err != nil {
			t.Fatal(err)
		}
	}
	var mu sync.Mutex
	seen := map[uuid.UUID]int{}
	arrived := make(chan struct{}, 2)
	release := make(chan struct{})
	pub := publisherFunc(func(ctx context.Context, env EventEnvelope) error {
		mu.Lock()
		seen[env.EventID]++
		first := len(seen) == 1 || len(seen) == 2
		mu.Unlock()
		if first {
			arrived <- struct{}{}
			select {
			case <-release:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		return nil
	})
	r := NewOutboxRelay(pool, pub, config.NATSConfig{OutboxBatchSize: 5}, nil)
	results := make(chan error, 2)
	for range 2 {
		go func() {
			n, e := r.RelayOnce(ctx)
			if n != 5 && e == nil {
				e = fmt.Errorf("claimed %d rows", n)
			}
			results <- e
		}()
	}
	for range 2 {
		select {
		case <-arrived:
		case <-ctx.Done():
			t.Fatal("replicas blocked each other")
		}
	}
	close(release)
	for range 2 {
		if e := <-results; e != nil {
			t.Fatal(e)
		}
	}
	if len(seen) != 10 {
		t.Fatal("events lost")
	}
	for _, n := range seen {
		if n != 1 {
			t.Fatal("duplicate claim")
		}
	}
	if count, e := r.PendingCount(ctx); e != nil || count != 0 {
		t.Fatal(count, e)
	}
	if _, err = admin.Exec(ctx, `UPDATE public.event_outbox SET delivered_at=NULL`); err != nil {
		t.Fatal(err)
	}
	calls := 0
	failure := errors.New("synthetic publish outage")
	r.pub = publisherFunc(func(context.Context, EventEnvelope) error {
		calls++
		if calls == 3 {
			return failure
		}
		return nil
	})
	n, err := r.RelayOnce(ctx)
	if n != 2 || !errors.Is(err, failure) {
		t.Fatal(n, err)
	}
	if count, e := r.PendingCount(ctx); e != nil || count != 8 {
		t.Fatal("partial progress not durable", count, e)
	}

	// Cancellation after a broker acknowledgment still commits the accepted prefix.
	if _, err = admin.Exec(ctx, `UPDATE public.event_outbox SET delivered_at=NULL`); err != nil {
		t.Fatal(err)
	}
	cancelled, stop := context.WithCancel(ctx)
	r.pub = publisherFunc(func(context.Context, EventEnvelope) error { stop(); return nil })
	n, err = r.RelayOnce(cancelled)
	stop()
	if n != 1 || !errors.Is(err, context.Canceled) {
		t.Fatal("cancelled partial relay", n, err)
	}
	if count, e := r.PendingCount(ctx); e != nil || count != 9 {
		t.Fatal("cancelled publish not recorded", count, e)
	}
	// Transaction rollback and read-only snapshots use the real restricted connection.
	sentinel := errors.New("rollback fixture")
	err = pool.WithTx(ctx, func(tx pgx.Tx) error {
		_, e := tx.Exec(ctx, `UPDATE public.event_outbox SET delivered_at=now()`)
		if e != nil {
			return e
		}
		return sentinel
	})
	if !errors.Is(err, sentinel) {
		t.Fatal(err)
	}
	if count, e := r.PendingCount(ctx); e != nil || count != 9 {
		t.Fatal("rollback changed rows", count, e)
	}
	err = pool.WithReadTx(ctx, func(tx pgx.Tx) error {
		_, e := tx.Exec(ctx, `UPDATE public.event_outbox SET delivered_at=now()`)
		return e
	})
	if !errors.As(err, &pe) || pe.Code != "25006" {
		t.Fatal("read-only write accepted")
	}
}
