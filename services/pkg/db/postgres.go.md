# `services/pkg/db/postgres.go`

## Purpose
Manages the PostgreSQL 17.12 connection pool (`pgxpool.Pool`), read/write/actor-scoped transaction helpers, and SQLSTATE-to-`AppError` mapping for all NustVerse Go HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`) and background workers (`worker-file-check`, `worker-notification`) (`SEC6`, `PER1`, `REL1`, `AGENTS.md`). Enforces the repository's closed-table database security boundary (`docs/database/application-schema.md`): all `public.*` tables/views and `app_private.*` functions revoke access from `anon`, `authenticated`, and `service_role`; backend services connect via a dedicated least-privilege PostgreSQL role (`nustverse_backend` or worker role) executing parameterized SQL exclusively.

**Architectural & Contradiction Reconciliation**:
- **Canonical DB package (`services/pkg/db/postgres.go`)**: Supersedes the earlier thin-stub `services/pkg/db/pool.go` (`services/pkg/go.mod.md`, `blueprint/CHECKLIST.md`).
- **Exact migration constraint & exception parity (`20261125000100`–`20261125001200`)**: Maps every actual SQLSTATE, `PRIMARY KEY` / `UNIQUE` index name (e.g., `file_hash_claims_pkey`, `support_requests_pending_batch_key`, `catalogue_requests_open_choice_key`, `resource_submissions_idempotency_key_key`), and `app_private.*` `RAISE EXCEPTION` message (`42501`, `23514`, `P0001`, `P0002`) cleanly to HTTP statuses and safe client error codes.
- **PgBouncer / Supabase Pooler compatibility**: Uses `pgx.QueryExecModeCacheDescribe` by default so unnamed/cached-describe execution works across both Supabase Session Pooler and Transaction Pooler without prepared-statement collisions.

## Imports
- `context`
- `crypto/tls`
- `errors`
- `fmt`
- `net/http`
- `strconv`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/jackc/pgx/v5/pgconn`
- `github.com/jackc/pgx/v5/pgxpool`
- `github.com/nustverse/nustverse/services/pkg/config`

## Exports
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
func (p *Pool) WithActorTx(ctx context.Context, actorID uuid.UUID, fn func(tx pgx.Tx) error) error

func MapPGError(err error) *AppError
func IsUniqueViolation(err error, constraintName string) bool
func IsRetryablePGError(err error) bool
```

Internal helpers:
```go
func mapConstraintViolation(pgErr *pgconn.PgError) *AppError
func mapInsufficientPrivilege(pgErr *pgconn.PgError) *AppError
func mapRaisedException(pgErr *pgconn.PgError) *AppError
```

## Connections to Other Files
- Configured via `config.DatabaseConfig` from `services/pkg/config/config.go` (`DATABASE_URL`, `DB_MAX_CONNS`, `DB_MIN_CONNS`, `DB_STATEMENT_TIMEOUT`, `DB_REQUIRE_TLS`).
- Constructed during startup and closed on graceful shutdown in all 5 `main.go` entrypoints:
  - `services/identity-catalogue/cmd/server/main.go`
  - `services/resource/cmd/server/main.go`
  - `services/moderation-search/cmd/server/main.go`
  - `services/worker-file-check/cmd/worker/main.go`
  - `services/worker-notification/cmd/worker/main.go`
- Injected into `services/pkg/middleware/auth.go` (`Verifier` actor lookup), `services/pkg/events/outbox.go` (`OutboxRelay` `SKIP LOCKED` polling), `services/pkg/telemetry/health.go` (`PingerCheck("postgres", ...)`), and every `internal/repository/*.go` module.
- `AppError` is serialized safely into HTTP JSON envelopes by `services/pkg/httputil/response.go` (`WriteAppError`).

## Endpoints / Logic Owned
*(Shared database package — exposes no HTTP routes directly.)*
- **Pool Initialization (`NewPool`)**:
  - Rejects empty `cfg.URL`; parses DSN via `pgxpool.ParseConfig(cfg.URL)` (redacting credentials on error).
  - Applies `MaxConns` (default `20`), `MinConns` (default `2`), `MaxConnLifetime` (`30m`), `MaxConnIdleTime` (`5m`), and `HealthCheckPeriod` (`1m`).
  - Sets `DefaultQueryExecMode = pgx.QueryExecModeCacheDescribe` for safe compatibility with Supabase PgBouncer session and transaction poolers.
  - Configures `ConnConfig.RuntimeParams["statement_timeout"] = strconv.FormatInt(cfg.StatementTimeout.Milliseconds(), 10)` (default `"5000"`, `5s` per `PER1`).
  - When `cfg.RequireTLS` is `true` (mandatory in `staging`/`production` for hosted Supabase Mumbai), enforces TLS (`MinVersion: tls.VersionTLS12` if `TLSConfig == nil`) and rejects plaintext local overrides.
  - Verifies live connectivity via `pool.Ping(ctx)` before returning.
- **Transaction Helpers (`WithTx`, `WithReadTx`, `WithActorTx`)**:
  - `WithTx`: opens `pgx.TxOptions{IsoLevel: pgx.ReadCommitted, AccessMode: pgx.ReadWrite}`, rolls back via `defer` with a bounded `context.WithoutCancel(ctx)` (`3s` timeout) on error/panic so row locks release even on cancelled HTTP requests, and commits on `nil`.
  - `WithReadTx`: opens `pgx.TxOptions{IsoLevel: pgx.ReadCommitted, AccessMode: pgx.ReadOnly}` for catalogue, search, directory, and queue reads.
  - `WithActorTx`: validates `actorID != uuid.Nil` (returning `401 unauthorized` `*AppError` otherwise), opens a read-write tx, executes `SELECT set_config('app.actor_id', $1, true)` (transaction-local), and runs `fn(tx)`. Repositories also pass `actorID` explicitly to `app_private.*` helpers (`submit_resource`, `review_resource`, `edit_contribution`, `request_contribution_option`, `review_catalogue_request`, `review_support_request`, `change_own_batch`).
- **SQLSTATE & Migration Exception Mapping (`MapPGError`)**:
  - Pass-through if `errors.As(err, &appErr)` already matches.
  - `pgx.ErrNoRows` or SQLSTATE `P0002` (`no_data_found` from `SELECT ... INTO STRICT`): HTTP `404` (`code: "not_found"`).
  - SQLSTATE `42501` (`insufficient_privilege` from `app_private.*` triggers/functions):
    - `"Resource is unavailable"` / `"File is unavailable"` (`20261125000500`) -> HTTP `404` (`code: "not_found"`).
    - `"Verified complete profile required"` / `"Moderator scope required"` / `"Contribution owner required"` / `"Administrator required"` / `"Review requires a different eligible reviewer"` / `"Invalid catalogue review or reviewer"` -> HTTP `403` (`code: "forbidden"`, safe message preserved).
  - SQLSTATE `23505` (`unique_violation`, inspected via `pgErr.ConstraintName`): HTTP `409` (`code: "conflict"`), covering:
    - `file_hash_claims_pkey` (`20261125000300`), `resource_submissions_idempotency_key_key` / `resource_submissions_revision_id_key` (`20261125000300`)
    - `resource_reports_pkey`, `helpful_votes_pkey`, `bookmarks_pkey` (`20261125000500`)
    - `support_requests_pending_batch_key` (`20261125000900`), `catalogue_requests_open_choice_key` (`20261125001100`)
    - `courses_school_id_normalized_code_key`, `course_offerings_course_id_term_id_instructor_id_key`, `campuses_code_key`, `schools_campus_id_abbreviation_key`, `programmes_school_name_key`, `course_aliases_course_alias_key`, `terms_year_season_key`, `allowed_email_domains_domain_key`, `resource_types_name_key`, `tags_name_key` (`20261125000100`, `20261125000300`).
  - SQLSTATE `23514` (`check_violation`, including `'A resource can have at most five tags'`, `'Link resources cannot contain files'`, `'Choose up to five distinct, active tags'`, `'A reason is required'`), `23503` (`foreign_key_violation`), `22P02` (`invalid_text_representation`), `22021` (`character_not_in_repertoire`): HTTP `422` (`code: "validation_error"`).
  - SQLSTATE `P0001` (`raise_exception` from `app_private.*`):
    - `"Daily upload limit reached"` (`20261125000800`) -> HTTP `429` (`code: "quota_exceeded"`).
    - `"Idempotency key already used"` (`20261125000800`), `"Request already reviewed"` (`20261125001200`), `"Further batch changes require administrator approval"` (`20261125000200`) -> HTTP `409` (`code: "conflict"`).
    - `"Sharing rights confirmation required"`, `"Complete the upload details before submission"`, `"Complete all file uploads before submission"`, `"Resource type is inactive"`, `"Invalid review decision"`, `"A reason is required"`, `"Decision and reason required"`, `"Contribution cannot be edited in its current state"`, `"A missing option must be requested from an editable draft"`, `"Invalid resource transition"` -> HTTP `422` (`code: "validation_error"`).
  - SQLSTATE `40001` (`serialization_failure`) or `40P01` (`deadlock_detected`): HTTP `503` (`code: "service_unavailable"`, `Retryable: true`).
  - Any other DB error -> HTTP `500` (`code: "internal_error"`, `Cause: err`, generic message).

## DB Tables & Functions Touched
- Executes parameterized queries and `app_private.*` RPC calls against the PostgreSQL 17.12 schema defined in `supabase/migrations/20261125000100`–`20261125001200` without owning migrations or altering schema DDL (`AGENTS.md`).

## Error Handling
- `NewPool` never includes `DATABASE_URL` passwords or DSN query tokens in returned error strings (`SEC8`, `AGENTS.md`).
- `MapPGError` always attaches the raw `err` to `AppError.Cause` for server-side `slog` logging while emitting only safe, user-facing `Message` values (`httputil.WriteAppError` masks all `5xx` causes).
- `IsUniqueViolation(err, constraintName)` and `IsRetryablePGError(err)` inspect `*pgconn.PgError` safely via `errors.As`.

## Config / Env Vars
- Consumes `config.DatabaseConfig` (`services/pkg/config/config.go`):
  - `DATABASE_URL` (required)
  - `DB_MAX_CONNS` (default `20`)
  - `DB_MIN_CONNS` (default `2`)
  - `DB_STATEMENT_TIMEOUT` (default `5s`)
  - `DB_REQUIRE_TLS` (default `false` in `local`, required `true` in `staging`/`production`).

## Test Notes
- **Unit tests (`postgres_test.go`)**:
  - `MapPGError` maps every SQLSTATE (`P0002`, `42501`, `23505`, `23503`, `23514`, `22P02`, `P0001`, `40001`, `40P01`), checks `IsUniqueViolation` for `file_hash_claims_pkey` and `support_requests_pending_batch_key`, verifies `"Daily upload limit reached"` -> `429 quota_exceeded`, `"Resource is unavailable"` -> `404 not_found`, and `"Moderator scope required"` -> `403 forbidden`.
  - `WithActorTx` rejects `uuid.Nil` without opening a transaction.
  - `NewPool` rejects empty `DATABASE_URL` and omits credentials from error messages.
- **Integration tests (disposable PostgreSQL 17.12 in CI)**:
  - `WithTx` rolls back on callback error and on panic; `WithReadTx` rejects `INSERT`/`UPDATE`.
