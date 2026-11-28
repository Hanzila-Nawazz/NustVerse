package repository

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nustverse/nustverse/services/pkg/db"
)

type fakeStore struct {
	tx                 *fakeTx
	beginErr           error
	commits, rollbacks int
}

func (s *fakeStore) WithTx(ctx context.Context, fn func(pgx.Tx) error) error {
	if s.beginErr != nil {
		return s.beginErr
	}
	if e := ctx.Err(); e != nil {
		return e
	}
	e := fn(s.tx)
	if e != nil {
		s.rollbacks++
	} else {
		s.commits++
	}
	return e
}
func (s *fakeStore) WithReadTx(ctx context.Context, fn func(pgx.Tx) error) error {
	return s.WithTx(ctx, fn)
}

type fakeTx struct {
	pgx.Tx
	rowValues         [][]any
	queryValues       [][][]any
	execErr           error
	execFailAt, execs int
	zeroAffected      bool
	statements        []string
}

func (tx *fakeTx) Exec(_ context.Context, q string, _ ...any) (pgconn.CommandTag, error) {
	tx.statements = append(tx.statements, q)
	tx.execs++
	if tx.execErr != nil && (tx.execFailAt == 0 || tx.execFailAt == tx.execs) {
		return pgconn.CommandTag{}, tx.execErr
	}
	if tx.zeroAffected {
		return pgconn.NewCommandTag("UPDATE 0"), nil
	}
	return pgconn.NewCommandTag("UPDATE 1"), nil
}
func (tx *fakeTx) QueryRow(_ context.Context, q string, _ ...any) pgx.Row {
	tx.statements = append(tx.statements, q)
	if len(tx.rowValues) == 0 {
		return fakeRow{err: pgx.ErrNoRows}
	}
	v := tx.rowValues[0]
	tx.rowValues = tx.rowValues[1:]
	return fakeRow{values: v}
}
func (tx *fakeTx) Query(_ context.Context, q string, _ ...any) (pgx.Rows, error) {
	tx.statements = append(tx.statements, q)
	if len(tx.queryValues) == 0 {
		return &fakeRows{}, nil
	}
	v := tx.queryValues[0]
	tx.queryValues = tx.queryValues[1:]
	return &fakeRows{values: v}, nil
}

type fakeRow struct {
	values []any
	err    error
}

func (r fakeRow) Scan(dest ...any) error {
	if r.err != nil {
		return r.err
	}
	if len(r.values) != len(dest) {
		return errors.New("fixture column mismatch")
	}
	for i, d := range dest {
		v := reflect.ValueOf(d).Elem()
		if r.values[i] == nil {
			v.SetZero()
		} else {
			value := reflect.ValueOf(r.values[i])
			if value.Type().AssignableTo(v.Type()) {
				v.Set(value)
			} else {
				return errors.New("fixture type mismatch")
			}
		}
	}
	return nil
}

type fakeRows struct {
	pgx.Rows
	values [][]any
	pos    int
}

func (r *fakeRows) Next() bool {
	if r.pos >= len(r.values) {
		return false
	}
	r.pos++
	return true
}
func (r *fakeRows) Scan(dest ...any) error { return (fakeRow{values: r.values[r.pos-1]}).Scan(dest...) }
func (r *fakeRows) Err() error             { return nil }
func (r *fakeRows) Close()                 {}
func resourceValues(res, user, course, off uuid.UUID) []any {
	return []any{res, "rejected", (*uuid.UUID)(nil), "Synthetic paper", user, "Synthetic student", "student@example.test", true, course, "CS-330", "Systems", off, (*string)(nil)}
}
func jobValues(id, user, res uuid.UUID) []any {
	title, course, reason := "Synthetic paper", "CS-330", "Synthetic reason"
	return []any{id, user, "student@example.test", "Synthetic student", true, (*uuid.UUID)(nil), "rejected", (*time.Time)(nil), 1, &res, &title, &course, &reason, (*uuid.UUID)(nil)}
}
func TestRecipientsInboxAndContext(t *testing.T) {
	res, user, course, off, event := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	tx := &fakeTx{rowValues: [][]any{resourceValues(res, user, course, off)}, queryValues: [][][]any{{{user}}, {{user}}}}
	s := &fakeStore{tx: tx}
	repo := &DeliveryRepo{s}
	ctx := context.Background()
	got, found, e := repo.LoadResourceContext(ctx, res)
	if e != nil || !found || got.Status != "rejected" || got.UploaderID != user {
		t.Fatal(got, found, e)
	}
	if _, found, e = repo.LoadResourceContext(ctx, uuid.New()); e != nil || found {
		t.Fatal(found, e)
	}
	ids, e := repo.ListScopedModeratorIDs(ctx, course, uuid.New())
	if e != nil || len(ids) != 1 {
		t.Fatal(ids, e)
	}
	ids, e = repo.ListCourseFollowerIDs(ctx, course, uuid.New())
	if e != nil || len(ids) != 1 {
		t.Fatal(ids, e)
	}
	if n, e := repo.CreateInboxNotifications(ctx, event, nil, "resource_rejected"); e != nil || n != 0 {
		t.Fatal(n, e)
	}
	if n, e := repo.CreateInboxNotifications(ctx, event, []uuid.UUID{user}, "resource_rejected"); e != nil || n != 1 {
		t.Fatal(n, e)
	}
	if !strings.Contains(strings.Join(tx.statements, "\n"), "ON CONFLICT") {
		t.Fatal("no inbox idempotency")
	}
	if NewDeliveryRepo(nil) == nil {
		t.Fatal("constructor")
	}
}
func TestEmailEnqueueClaimAndOutcomes(t *testing.T) {
	ctx := WithAttempt(context.Background(), 1)
	id, user, res, event := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	tx := &fakeTx{rowValues: [][]any{{id}, jobValues(id, user, res)}}
	s := &fakeStore{tx: tx}
	repo := &DeliveryRepo{s}
	j, e := repo.EnqueueEmailDelivery(ctx, user, event, "rejected")
	if e != nil || j == nil || j.ID != id {
		t.Fatal(j, e)
	}
	if j, e = repo.EnqueueEmailDelivery(ctx, user, event, "rejected"); e != nil || j != nil {
		t.Fatal(j, e)
	}
	if _, e = repo.EnqueueEmailDelivery(ctx, user, event, "published"); e == nil {
		t.Fatal("invalid email kind")
	}
	tx.queryValues = [][][]any{{jobValues(id, user, res)}}
	jobs, e := repo.ClaimDueEmailDeliveries(ctx, 1, time.Minute)
	if e != nil || len(jobs) != 1 {
		t.Fatal(jobs, e)
	}
	if _, e = repo.ClaimDueEmailDeliveries(ctx, 0, time.Minute); e == nil {
		t.Fatal("invalid claim")
	}
	for _, fn := range []func() error{func() error { return repo.MarkEmailSent(ctx, id) }, func() error { return repo.ScheduleEmailRetry(ctx, id, time.Minute, "temporary") }, func() error { return repo.SuppressEmailDelivery(ctx, id, "optout") }, func() error { return repo.MarkEmailTerminalFailure(ctx, id, "permanent") }} {
		if e := fn(); e != nil {
			t.Fatal(e)
		}
	}
	if e = repo.ScheduleEmailRetry(ctx, id, 0, ""); e == nil {
		t.Fatal("invalid retry")
	}
	tx.zeroAffected = true
	if repo.MarkEmailSent(ctx, id) == nil {
		t.Fatal("lost claim accepted")
	}
	tx.zeroAffected = false
	tx.execErr = &pgconn.PgError{Code: "40001"}
	if e = repo.MarkEmailSent(ctx, id); e == nil {
		t.Fatal("lost DB error")
	}
	var a *db.AppError
	if !errors.As(e, &a) || !a.Retryable {
		t.Fatal("retry error lost", e)
	}
}
func TestDigestPersistenceAndFailures(t *testing.T) {
	ctx := context.Background()
	tx := &fakeTx{rowValues: [][]any{{3, 1}}}
	repo := &DeliveryRepo{&fakeStore{tx: tx}}
	if n, e := repo.EnqueueDailyModeratorDigests(ctx, time.Now()); e != nil || n != 1 {
		t.Fatal(n, e)
	}
	if n, es, e := repo.LoadModeratorDigestCounts(ctx, uuid.New()); e != nil || n != 3 || es != 1 {
		t.Fatal(n, es, e)
	}
	joined := strings.Join(tx.statements, "\n")
	if !strings.Contains(joined, "r.uploader_id<>") || !strings.Contains(joined, "role_code='moderator'") {
		t.Fatal("digest scope missing")
	}
	s := &fakeStore{beginErr: errors.New("unavailable")}
	repo = &DeliveryRepo{s}
	if _, _, e := repo.LoadResourceContext(ctx, uuid.New()); e == nil {
		t.Fatal("DB failure lost")
	}
	if mapped(nil) != nil {
		t.Fatal("nil mapping")
	}
}
