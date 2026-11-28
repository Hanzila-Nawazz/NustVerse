// Package db provides bounded worker persistence and safe SQLSTATE classification.
package db

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/nustverse/nustverse/services/pkg/config"
)

type Querier interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}
type transactionBeginner interface {
	BeginTx(context.Context, pgx.TxOptions) (pgx.Tx, error)
}
type Pool struct {
	Raw      *pgxpool.Pool
	beginner transactionBeginner
}
type AppError struct {
	HTTPStatus    int
	Code, Message string
	Retryable     bool
	Cause         error
}

func (e *AppError) Error() string { return e.Message }
func (e *AppError) Unwrap() error { return e.Cause }

func poolConfig(cfg config.DatabaseConfig) (*pgxpool.Config, error) {
	u, parseErr := url.Parse(cfg.URL)
	if parseErr != nil || u.Hostname() == "" || u.User == nil || u.User.Username() == "" || (u.Scheme != "postgres" && u.Scheme != "postgresql") {
		return nil, errors.New("invalid DATABASE_URL")
	}
	if cfg.MaxConns < 1 || cfg.MinConns < 0 || cfg.MinConns > cfg.MaxConns || cfg.StatementTimeout <= 0 {
		return nil, errors.New("invalid database pool configuration")
	}
	pc, err := pgxpool.ParseConfig(cfg.URL)
	if err != nil {
		return nil, errors.New("invalid DATABASE_URL")
	}
	cc := pc.ConnConfig
	if cfg.RequireTLS {
		if cc.TLSConfig == nil {
			return nil, errors.New("DATABASE_URL requires verified TLS")
		}
		// Discard sslmode=prefer fallbacks and enforce host verification for every dial.
		cc.TLSConfig = cc.TLSConfig.Clone()
		cc.TLSConfig.InsecureSkipVerify = false
		cc.TLSConfig.ServerName = cc.Host
		cc.TLSConfig.MinVersion = tls.VersionTLS12
		cc.Fallbacks = nil
	}
	pc.MaxConns = cfg.MaxConns
	pc.MinConns = cfg.MinConns
	pc.MaxConnLifetime = 30 * time.Minute
	pc.MaxConnIdleTime = 5 * time.Minute
	cc.ConnectTimeout = 5 * time.Second
	cc.DefaultQueryExecMode = pgx.QueryExecModeCacheDescribe
	cc.RuntimeParams["statement_timeout"] = fmt.Sprint(max(1, cfg.StatementTimeout.Milliseconds()))
	return pc, nil
}
func NewPool(ctx context.Context, cfg config.DatabaseConfig) (*Pool, error) {
	pc, err := poolConfig(cfg)
	if err != nil {
		return nil, err
	}
	start, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	raw, err := pgxpool.NewWithConfig(start, pc)
	if err != nil {
		return nil, errors.New("database pool initialization failed")
	}
	if err = raw.Ping(start); err != nil {
		raw.Close()
		return nil, errors.New("database startup ping failed")
	}
	return &Pool{Raw: raw}, nil
}
func (p *Pool) Close() {
	if p != nil && p.Raw != nil {
		p.Raw.Close()
	}
}
func (p *Pool) Ping(ctx context.Context) error { return p.Raw.Ping(ctx) }
func (p *Pool) Querier() Querier               { return p.Raw }
func (p *Pool) WithTx(ctx context.Context, fn func(pgx.Tx) error) error {
	return p.withTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted, AccessMode: pgx.ReadWrite}, fn)
}
func (p *Pool) WithReadTx(ctx context.Context, fn func(pgx.Tx) error) error {
	return p.withTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}, fn)
}
func (p *Pool) withTx(ctx context.Context, opts pgx.TxOptions, fn func(pgx.Tx) error) error {
	var b transactionBeginner = p.Raw
	if p.beginner != nil {
		b = p.beginner
	}
	tx, err := b.BeginTx(ctx, opts)
	if err != nil {
		return err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		_ = tx.Rollback(cleanup)
	}()
	if err = fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
func MapPGError(err error) *AppError {
	if err == nil {
		return nil
	}
	var existing *AppError
	if errors.As(err, &existing) {
		return existing
	}
	a := &AppError{HTTPStatus: 500, Code: "internal_error", Message: "Database operation failed", Cause: err}
	if errors.Is(err, pgx.ErrNoRows) {
		a.HTTPStatus = 404
		a.Code = "not_found"
		a.Message = "Record not found"
		return a
	}
	var p *pgconn.PgError
	if errors.As(err, &p) {
		switch p.Code {
		case "42501":
			a.HTTPStatus = 403
			a.Code = "forbidden"
			a.Message = "Operation not permitted"
		case "23505":
			a.HTTPStatus = 409
			a.Code = "conflict"
			a.Message = "Record already exists"
		case "23514", "23503", "23502", "22P02":
			a.HTTPStatus = 422
			a.Code = "invalid_data"
			a.Message = "Invalid record data"
		}
	}
	a.Retryable = IsRetryablePGError(err)
	if a.Retryable {
		a.HTTPStatus = 503
		a.Code = "database_retry"
		a.Message = "Database temporarily unavailable"
	}
	return a
}
func IsUniqueViolation(err error, constraintName string) bool {
	var p *pgconn.PgError
	return errors.As(err, &p) && p.Code == "23505" && p.ConstraintName == constraintName
}
func IsRetryablePGError(err error) bool {
	var p *pgconn.PgError
	if errors.As(err, &p) {
		return p.Code == "40001" || p.Code == "40P01" || p.Code == "55P03" || p.Code == "53300" || p.Code == "57P01" || len(p.Code) >= 2 && p.Code[:2] == "08"
	}
	return pgconn.SafeToRetry(err)
}
