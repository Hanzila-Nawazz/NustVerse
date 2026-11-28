package db

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/nustverse/nustverse/services/pkg/config"
)

type fakeTx struct {
	pgx.Tx
	commits, rollbacks int
	commitErr          error
	clean              bool
}

func (t *fakeTx) Commit(ctx context.Context) error {
	t.commits++
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return t.commitErr
}
func (t *fakeTx) Rollback(ctx context.Context) error {
	t.rollbacks++
	t.clean = ctx.Err() == nil
	return nil
}

type fakeBegin struct {
	tx   *fakeTx
	opts pgx.TxOptions
	err  error
}

func (b *fakeBegin) BeginTx(_ context.Context, opts pgx.TxOptions) (pgx.Tx, error) {
	b.opts = opts
	return b.tx, b.err
}
func TestTransactionLifecycle(t *testing.T) {
	for _, scenario := range []string{"commit", "error", "cancel", "panic", "commit_error", "begin_error", "read"} {
		t.Run(scenario, func(t *testing.T) {
			tx := &fakeTx{}
			b := &fakeBegin{tx: tx}
			p := &Pool{beginner: b}
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			want := errors.New("synthetic")
			if scenario == "commit_error" {
				tx.commitErr = want
			}
			if scenario == "begin_error" {
				b.err = want
			}
			callback := func(pgx.Tx) error {
				switch scenario {
				case "error":
					return want
				case "cancel":
					cancel()
					return ctx.Err()
				case "panic":
					panic(want)
				}
				return nil
			}
			if scenario == "panic" {
				func() {
					defer func() {
						if recover() != want {
							t.Error("panic lost")
						}
					}()
					_ = p.WithTx(ctx, callback)
				}()
			} else {
				var err error
				if scenario == "read" {
					err = p.WithReadTx(ctx, callback)
				} else {
					err = p.WithTx(ctx, callback)
				}
				if (scenario == "commit" || scenario == "read") && err != nil {
					t.Fatal(err)
				}
				if scenario != "commit" && scenario != "read" && err == nil {
					t.Fatal("lost error")
				}
			}
			if scenario == "begin_error" {
				if tx.rollbacks != 0 {
					t.Fatal("rollback without tx")
				}
				return
			}
			if tx.rollbacks != 1 || !tx.clean {
				t.Fatal("cleanup missing or cancelled")
			}
			if scenario == "read" && (b.opts.AccessMode != pgx.ReadOnly || b.opts.IsoLevel != pgx.RepeatableRead) {
				t.Fatal(b.opts)
			}
			if (scenario == "error" || scenario == "cancel" || scenario == "panic") && tx.commits != 0 {
				t.Fatal("committed failure")
			}
		})
	}
}
func TestClassification(t *testing.T) {
	if MapPGError(nil) != nil {
		t.Fatal("nil")
	}
	for _, test := range []struct {
		err    error
		status int
		retry  bool
	}{{pgx.ErrNoRows, 404, false}, {&pgconn.PgError{Code: "42501", Message: "private"}, 403, false}, {&pgconn.PgError{Code: "23505", ConstraintName: "file_hash_claims_pkey"}, 409, false}, {&pgconn.PgError{Code: "23514"}, 422, false}, {&pgconn.PgError{Code: "40001"}, 503, true}, {&pgconn.PgError{Code: "40P01"}, 503, true}, {&pgconn.PgError{Code: "08006"}, 503, true}, {errors.New("private"), 500, false}} {
		a := MapPGError(fmt.Errorf("wrapped: %w", test.err))
		if a.HTTPStatus != test.status || a.Retryable != test.retry || a.Error() == "private" || !errors.Is(a, test.err) {
			t.Fatal(a)
		}
		if MapPGError(a) != a {
			t.Fatal("classification not stable")
		}
	}
	e := &pgconn.PgError{Code: "23505", ConstraintName: "file_hash_claims_pkey"}
	if !IsUniqueViolation(e, "file_hash_claims_pkey") || IsUniqueViolation(e, "other") {
		t.Fatal("constraint ignored")
	}
}
func TestPoolConfigAndStartupCleanup(t *testing.T) {
	cfg := config.DatabaseConfig{URL: "postgres://worker@127.0.0.1:1/test?sslmode=disable", MaxConns: 4, StatementTimeout: 5 * time.Second}
	pc, err := poolConfig(cfg)
	if err != nil || pc.ConnConfig.DefaultQueryExecMode != pgx.QueryExecModeCacheDescribe || pc.ConnConfig.RuntimeParams["statement_timeout"] != "5000" {
		t.Fatal(err)
	}
	cfg.RequireTLS = true
	if _, err = poolConfig(cfg); err == nil {
		t.Fatal("accepted disabled TLS")
	}
	cfg.URL = "postgres://worker@localhost/test?sslmode=require"
	pc, err = poolConfig(cfg)
	if err != nil || pc.ConnConfig.TLSConfig.InsecureSkipVerify || pc.ConnConfig.TLSConfig.ServerName != "localhost" || len(pc.ConnConfig.Fallbacks) != 0 {
		t.Fatal("unverified TLS")
	}
	cfg.URL = "postgres://worker@127.0.0.1:1/test?sslmode=disable"
	cfg.RequireTLS = false
	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	if p, err := NewPool(ctx, cfg); err == nil || p != nil {
		t.Fatal("unavailable pool accepted")
	}
	var p *Pool
	p.Close()
	(&Pool{}).Close()
	cfg.MaxConns = 0
	if _, err = poolConfig(cfg); err == nil {
		t.Fatal("invalid bounds")
	}
	cfg.MaxConns = 4
	cfg.URL = "://"
	if _, err = poolConfig(cfg); err == nil {
		t.Fatal("invalid DSN")
	}
}
