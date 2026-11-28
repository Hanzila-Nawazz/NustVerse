# `services/pkg/db/postgres.go`

## Worker persistence exports
Import pgx/v5, pgconn, pgxpool, context, TLS, errors, time and config. Reusable only by retained workers;
AppError is an internal classification, never an HTTP handler.

```go
package db

type Querier interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

type Pool struct {
	Raw *pgxpool.Pool
}

type AppError struct {
	HTTPStatus int
	Code       string
	Message    string
	Retryable  bool
	Cause      error
}

func (e *AppError) Error() string
func (e *AppError) Unwrap() error

func NewPool(ctx context.Context, cfg config.DatabaseConfig) (*Pool, error)
func (p *Pool) Close()
func (p *Pool) Ping(ctx context.Context) error
func (p *Pool) Querier() Querier

func (p *Pool) WithTx(ctx context.Context, fn func(tx pgx.Tx) error) error
func (p *Pool) WithReadTx(ctx context.Context, fn func(tx pgx.Tx) error) error

func MapPGError(err error) *AppError
func IsUniqueViolation(err error, constraintName string) bool
func IsRetryablePGError(err error) bool
```

## Behavior and testing
NewPool applies config pool bounds (local default4), connect timeout5s, lifetime30m, idle5m, statement5s,
verified TLS outside local and bounded startup Ping. QueryExecModeCacheDescribe for pooler compatibility.
WithTx uses read-committed read-write and guaranteed bounded rollback/release on error/cancel/panic;
WithReadTx read-only snapshot, parameterized queries exclusively. No dynamic actor context or JWT handling.
MapPGError inspects SQLSTATE and known constraint names: no rows404, privilege403, unique409, check422,
serialization/deadlock retryable; raw details never included in safe Message. IsUniqueViolation must check
constraintName so file_hash_claims contention is distinct from arbitrary unique errors. No grants at startup.
Current migrations revoke ordinary role access. Restricted worker roles/grants require reviewed forward
migration before runtime integration; never imply nustverse_backend already exists or use DB owner fallback.
Tests: tx commit/rollback/cancel, pool cleanup, TLS validation, classification by SQLSTATE/constraint,
concurrent lease/hash/report fixtures locally with granted restricted test roles; denied writes otherwise.

## Connection and test details
Require a postgres/postgresql URL with an explicit username and hostname, rather than implicit
PGUSER/PGHOST settings or a database-owner default. Verified TLS clones the pgx TLS config, sets hostname verification and
TLS 1.2 minimum, and removes plaintext fallback hosts. Generic transaction commits honor caller
cancellation. Read-only transactions use repeatable-read snapshots; rollback uses a detached 2s
cleanup context on errors, cancellation and panic. NewPool always pings before returning.
Unit transaction fakes and local outbox integration cover commit/rollback/cancellation, cleanup and
restricted/denied/read-only writes. Whole-schema lease/hash/report concurrency fixtures belong to
the later worker/API integration phase and are not claimed as shared-module verification.
