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
func TestClaimsAndDiscovery(t *testing.T) {
	job, rev, res, user, off, course, file := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	now := time.Now()
	for _, stale := range []bool{false, true} {
		tx := &fakeTx{rowValues: [][]any{{job, rev, int16(1)}, {res, user, off, course, "Synthetic paper", "files", (*string)(nil), "processing", rev}}, queryValues: [][][]any{{{file, rev, int16(1), "paper.pdf", int64(13), "minio", "quarantine", "synthetic/key", "quarantine", &now}}}}
		if stale {
			tx.rowValues[1][7] = "pending_review"
		}
		store := &fakeStore{tx: tx}
		repo := &CheckRepo{store}
		j, claimed, e := repo.ClaimJob(context.Background(), job, time.Minute)
		if e != nil || claimed == stale {
			t.Fatal(j, claimed, e)
		}
		if !stale && (len(j.Files) != 1 || j.Attempts != 1) {
			t.Fatal("claim not hydrated")
		}
		if store.commits != 1 {
			t.Fatal("claim not atomic")
		}
	}
	tx := &fakeTx{}
	repo := &CheckRepo{&fakeStore{tx: tx}}
	if _, claimed, e := repo.ClaimJobByRevision(context.Background(), rev, time.Minute); e != nil || claimed {
		t.Fatal(claimed, e)
	}
	if _, _, e := repo.ClaimJob(context.Background(), uuid.Nil, time.Minute); e == nil {
		t.Fatal("nil claim")
	}
	tx.queryValues = [][][]any{{{job}, {rev}}}
	ids, e := repo.ListDueJobIDs(context.Background(), 2)
	if e != nil || len(ids) != 2 {
		t.Fatal(ids, e)
	}
	if _, e = repo.ListDueJobIDs(context.Background(), 0); e == nil {
		t.Fatal("zero limit")
	}
	if NewCheckRepo(nil) == nil {
		t.Fatal("constructor")
	}
}
func guardedRepo(job, resource, revision uuid.UUID) (*CheckRepo, *fakeStore) {
	tx := &fakeTx{rowValues: [][]any{{int16(1)}, {resource}}}
	store := &fakeStore{tx: tx}
	return &CheckRepo{store}, store
}
func TestAtomicTransitionsAndDuplicateRollback(t *testing.T) {
	ctx := WithAttempt(context.Background(), 1)
	job, res, rev, course, file := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	p := MarkPassedParams{JobID: job, ResourceID: res, RevisionID: rev, CourseID: course, Title: "Synthetic paper", SimilarityMin: 0.6, Files: []CheckedFileUpdate{{StorageContainer: "resources", FileID: file, DetectedFormat: "pdf", SHA256: strings.Repeat("a", 64), AntivirusResult: "clean", ExtractedPages: 1}}}
	repo, s := guardedRepo(job, res, rev)
	if e := repo.MarkRevisionPassed(ctx, p); e != nil {
		t.Fatal(e)
	}
	if s.commits != 1 || s.rollbacks != 0 {
		t.Fatal("pass not atomic")
	}
	joined := strings.Join(s.tx.statements, "\n")
	if !strings.Contains(joined, "resource_duplicate_flags") || !strings.Contains(joined, "queue_content_check") {
		t.Fatal("missing pass effects")
	}
	repo, s = guardedRepo(job, res, rev)
	s.tx.execErr = &pgconn.PgError{Code: "23505", ConstraintName: "file_hash_claims_pkey"}
	s.tx.execFailAt = 1
	winner := uuid.New()
	s.tx.rowValues = append(s.tx.rowValues, []any{p.Files[0].SHA256, winner, uuid.New()})
	e := repo.MarkRevisionPassed(ctx, p)
	var dup *HashDuplicateError
	if !errors.As(e, &dup) || dup.Conflict.ExistingFileID != winner || s.rollbacks != 1 || dup.Error() == "" {
		t.Fatal(e)
	}
	repo, s = guardedRepo(job, res, rev)
	if e = repo.RejectRevision(ctx, RejectRevisionParams{JobID: job, ResourceID: res, RevisionID: rev, Reason: "Malware detected", Files: []RejectedFileUpdate{{FileID: file, AntivirusResult: "infected"}}}); e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(strings.Join(s.tx.statements, "\n"), "audit_log") {
		t.Fatal("missing audit")
	}
	repo, s = guardedRepo(job, res, rev)
	if e = repo.MarkCheckFailed(ctx, job, res, rev, "unavailable"); e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(strings.Join(s.tx.statements, "\n"), "check_failed") {
		t.Fatal("missing failure state")
	}
	repo, s = guardedRepo(job, res, rev)
	s.tx.rowValues[0][0] = int16(2)
	if !errors.Is(repo.MarkRevisionPassed(ctx, p), ErrLeaseLost) || s.rollbacks != 1 {
		t.Fatal("stale worker wrote data")
	}
	repo, s = guardedRepo(job, res, rev)
	s.tx.zeroAffected = true
	if repo.MarkRevisionPassed(ctx, p) == nil {
		t.Fatal("foreign file accepted")
	}
	p.SimilarityMin = 0.5
	if repo.MarkRevisionPassed(ctx, p) == nil {
		t.Fatal("invalid threshold")
	}
	if repo.RejectRevision(ctx, RejectRevisionParams{Reason: "bad", Details: map[string]any{"invalid": func() {}}}) == nil {
		t.Fatal("invalid JSON")
	}
	if repo.RejectRevision(ctx, RejectRevisionParams{}) == nil {
		t.Fatal("missing reason")
	}
}
func TestLeasesRetryLookupAndRecovery(t *testing.T) {
	ctx := WithAttempt(context.Background(), 1)
	id, rev, res := uuid.New(), uuid.New(), uuid.New()
	tx := &fakeTx{}
	repo := &CheckRepo{&fakeStore{tx: tx}}
	if repo.ExtendLease(ctx, id, time.Minute) != nil || repo.RequeueJob(ctx, id, time.Second, "safe") != nil {
		t.Fatal("lease/retry")
	}
	tx.zeroAffected = true
	if !errors.Is(repo.ExtendLease(ctx, id, time.Minute), ErrLeaseLost) || !errors.Is(repo.RequeueJob(ctx, id, time.Second, "safe"), ErrLeaseLost) {
		t.Fatal("lost lease not detected")
	}
	if repo.ExtendLease(ctx, id, 0) == nil || repo.RequeueJob(ctx, id, 0, "") == nil {
		t.Fatal("invalid interval")
	}
	if c, e := repo.LookupHashClaim(ctx, strings.Repeat("a", 64), id); e != nil || c != nil {
		t.Fatal(c, e)
	}
	tx.rowValues = [][]any{{strings.Repeat("a", 64), id, res}}
	if c, e := repo.LookupHashClaim(ctx, strings.Repeat("a", 64), uuid.New()); e != nil || c == nil {
		t.Fatal(c, e)
	}
	for _, stale := range []bool{false, true} {
		tx := &fakeTx{queryValues: [][][]any{{{id, rev, res}}}, rowValues: [][]any{{rev, "processing"}}}
		if stale {
			tx.rowValues[0][1] = "published"
		}
		repo := &CheckRepo{&fakeStore{tx: tx}}
		n, e := repo.FailExpiredExhaustedJobs(ctx, 1)
		if e != nil || n != 1 {
			t.Fatal(n, e)
		}
	}
	if _, e := repo.FailExpiredExhaustedJobs(ctx, 0); e == nil {
		t.Fatal("invalid limit")
	}
	var mapped *db.AppError = db.MapPGError(&pgconn.PgError{Code: "40001"})
	if !mapped.Retryable {
		t.Fatal("retry classification")
	}
}
