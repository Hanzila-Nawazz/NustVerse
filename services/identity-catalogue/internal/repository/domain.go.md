# `services/identity-catalogue/internal/repository/domain.go`

## Purpose
PostgreSQL data-access repository for `public.allowed_email_domains` and registration email domain enforcement (`AUTH1`, `ADM1`, `ADM4`, `SEC7`, `20261125000100`, `20261125000400`, `20261125000800`). Supports the Supabase Before User Created auth hook (`auth_hook.go`) via `app_private.is_allowed_registration_email`, public registration domain hints, and audited administrator CRUD over institutional email domains.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `catalogue_repo.go` & `admin_repo.go` (`blueprint/CHECKLIST.md`)**: In the consolidated `identity-catalogue` architecture (`cmd/server/main.go.md`, `catalogue_repo.go.md`, `admin_repo.go.md`), `IsAllowedRegistrationEmail` and `ListActiveAllowedDomains` reside on `CatalogueRepo` (`services/identity-catalogue/internal/repository/catalogue_repo.go`) while `ListAllowedDomains`, `CreateAllowedDomain`, and `UpdateAllowedDomain` reside on `AdminRepo` (`services/identity-catalogue/internal/repository/admin_repo.go`). If `domain.go` is kept as a dedicated `DomainRepo` (or shared helper file within `package repository`), it MUST share the exact types, SQL columns, audit behavior, and error mapping below so `catalogue_repo.go`, `admin_repo.go`, `auth_hook.go`, and `admin.go` stay consistent.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Exact SQL column name (`is_active`, NOT `active`)**: In `supabase/migrations/20261125000100_create_academic_catalogue.sql`, the column is **`is_active boolean NOT NULL DEFAULT true`**, NOT `active`.
  2. **Exact struct & PK-based update (`AllowedEmailDomain` keyed by `id uuid.UUID`)**: `admin.go.md` and `admin_repo.go.md` expose `PATCH /api/v1/admin/domains/{id}` using `AllowedEmailDomain { ID, Domain, SchoolID, IsActive, CreatedAt }` (`UpdateAllowedDomain` updating `school_id` and `is_active` by `id`), replacing the thin stub's `SetDomainActive(ctx, domain, active)` keyed by `domain string`.
  3. **Atomic `public.audit_log` writes (`ADM4`, `PROJECT_CONTEXT.md`)**: Every administrator mutation (`CreateAllowedDomain`, `UpdateAllowedDomain`) MUST execute inside `pool.WithTx` and insert an append-only `public.audit_log` entry recording `actor_id`, `entity_type = 'allowed_email_domain'`, `entity_id`, `action`, required `reason`, and `details` in the same transaction.
  4. **Uses `services/pkg/db` (`db.Pool`, `db.MapPGError`), NOT raw `pgxpool` or `errors.Conflict`**: Parameterized queries use `pool.WithReadTx` / `pool.WithTx` and map PostgreSQL errors (`23505`, `23503`, `23514`) uniformly into `*db.AppError`.
  5. **Catalogue-hint boundary (`docs/database/academic-catalogue.md`)**: `allowed_email_domains.school_id` is strictly an optional catalogue hint — it NEVER establishes a student's profile `programme_id`, `school_id`, or permissions.

## Imports
- `context`
- `errors`
- `net/http`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/jackc/pgx/v5`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
```go
package repository

type AllowedEmailDomain struct {
	ID        uuid.UUID  `json:"id"`
	Domain    string     `json:"domain"`
	SchoolID  *uuid.UUID `json:"school_id,omitempty"`
	IsActive  bool       `json:"is_active"`
	CreatedAt time.Time  `json:"created_at"`
}

type CreateAllowedDomainParams struct {
	ActorID  uuid.UUID
	Domain   string
	SchoolID *uuid.UUID
	Reason   string
}

type UpdateAllowedDomainParams struct {
	ActorID     uuid.UUID
	ID          uuid.UUID
	SchoolID    *uuid.UUID
	ClearSchool bool
	IsActive    *bool
	Reason      string
}

type DomainRepository interface {
	IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
	ListActiveAllowedDomains(ctx context.Context) ([]string, error)
	ListAllowedDomains(ctx context.Context) ([]AllowedEmailDomain, error)
	CreateAllowedDomain(ctx context.Context, p CreateAllowedDomainParams) (AllowedEmailDomain, error)
	UpdateAllowedDomain(ctx context.Context, p UpdateAllowedDomainParams) (AllowedEmailDomain, error)
}

type DomainRepo struct {
	pool *db.Pool
}

func NewDomainRepo(pool *db.Pool) *DomainRepo
func (r *DomainRepo) IsAllowedRegistrationEmail(ctx context.Context, email string) (bool, error)
func (r *DomainRepo) ListActiveAllowedDomains(ctx context.Context) ([]string, error)
func (r *DomainRepo) ListAllowedDomains(ctx context.Context) ([]AllowedEmailDomain, error)
func (r *DomainRepo) CreateAllowedDomain(ctx context.Context, p CreateAllowedDomainParams) (AllowedEmailDomain, error)
func (r *DomainRepo) UpdateAllowedDomain(ctx context.Context, p UpdateAllowedDomainParams) (AllowedEmailDomain, error)
```
*(Note: Legacy interface names `IsAllowedEmail`, `AddDomain`, `SetDomainActive` from the earlier draft are superseded by `IsAllowedRegistrationEmail`, `CreateAllowedDomain`, and `UpdateAllowedDomain` across `CatalogueRepository` and `AdminRepository`.)*

## Connections to Other Files
- Uses `db.Pool` (`WithReadTx`, `WithTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Reuses `insertAuditLog` (`services/identity-catalogue/internal/repository/admin_repo.go`) and shares `AllowedEmailDomain`, `CreateAllowedDomainParams`, and `UpdateAllowedDomainParams` across `package repository`.
- Satisfies domain lookup needs of:
  - `services/identity-catalogue/internal/service/catalogue_service.go` (`IsAllowedRegistrationEmail`, `ListAllowedDomains`) -> `services/identity-catalogue/internal/handler/auth_hook.go` (`POST /internal/auth/hooks/before-user-created`) & `catalogue.go` (`GET /api/v1/auth/allowed-domains`)
  - `services/identity-catalogue/internal/service/admin_service.go` (`ListAllowedDomains`, `CreateAllowedDomain`, `UpdateAllowedDomain`) -> `services/identity-catalogue/internal/handler/admin.go` (`GET/POST /api/v1/admin/domains`, `PATCH /api/v1/admin/domains/{id}`).

## Endpoints / Logic Owned
- **Registration Email Check (`IsAllowedRegistrationEmail`, `AUTH1`)**:
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT app_private.is_allowed_registration_email($1)
    ```
  - Passes `strings.TrimSpace(email)`. The SQL helper (`20261125000800`) validates basic `local@domain` syntax (`^[^@[:space:]]+@[^@[:space:]]+$`) and checks `EXISTS (SELECT 1 FROM public.allowed_email_domains d WHERE d.is_active AND d.domain = lower(split_part(email_address, '@', 2)))`, matching exact domains (not arbitrary wildcards) and returning `false` on malformed/NULL inputs.
  - Never logs full student email addresses (`SEC7`).
- **Public Registration Domain Hints (`ListActiveAllowedDomains`, `AUTH1`)**:
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT domain
    FROM public.allowed_email_domains
    WHERE is_active = true
    ORDER BY domain ASC
    ```
  - Returns `[]string{}` (non-nil slice) containing domain strings only (omits `id` and `school_id`).
- **Admin Domain Listing (`ListAllowedDomains`, `ADM1`)**:
  - Executes inside `r.pool.WithReadTx`:
    ```sql
    SELECT id, domain, school_id, is_active, created_at
    FROM public.allowed_email_domains
    ORDER BY domain ASC
    ```
  - Returns `[]AllowedEmailDomain{}` (non-nil slice).
- **Admin Domain Creation (`CreateAllowedDomain`, `ADM1`, `ADM4`)**:
  - Normalizes `domain := strings.ToLower(strings.TrimSpace(p.Domain))`.
  - Executes inside `r.pool.WithTx`:
    1. `INSERT INTO public.allowed_email_domains (domain, school_id) VALUES ($1, $2) RETURNING id, domain, school_id, is_active, created_at`.
    2. Inserts into `public.audit_log (actor_id, entity_type, entity_id, action, reason, details)` with `entity_type = 'allowed_email_domain'`, `action = 'created'`, `reason = p.Reason`, and `details = {"domain": created.Domain, "school_id": created.SchoolID}`.
- **Admin Domain Update (`UpdateAllowedDomain`, `ADM1`, `ADM4`)**:
  - Executes inside `r.pool.WithTx`:
    1. Locks existing row `SELECT id, domain, school_id, is_active, created_at FROM public.allowed_email_domains WHERE id = $1 FOR UPDATE` (`404 not_found` if absent).
    2. Computes next `school_id` (`nil` if `p.ClearSchool`, `*p.SchoolID` if `p.SchoolID != nil`, else existing) and next `is_active` (`*p.IsActive` if non-nil, else existing).
    3. `UPDATE public.allowed_email_domains SET school_id = $2, is_active = $3 WHERE id = $1 RETURNING id, domain, school_id, is_active, created_at`.
    4. Inserts into `public.audit_log (actor_id, entity_type, entity_id, action, reason, details)` with `entity_type = 'allowed_email_domain'`, `action = 'updated'` (or `'deactivated'`/`'reactivated'` when `is_active` flips), `reason = p.Reason`, and previous/new metadata in `details`.

## DB Tables & Columns Touched
- `public.allowed_email_domains`:
  - `id` (`uuid`, PK)
  - `domain` (`text`, `UNIQUE` constraint `allowed_email_domains_domain_key`, `CHECK` constraint `allowed_email_domains_format`: `length(domain) <= 253 AND domain = lower(domain) AND domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'`)
  - `school_id` (`uuid`, nullable FK -> `public.schools(id)` `ON DELETE RESTRICT`)
  - `is_active` (`boolean NOT NULL DEFAULT true`)
  - `created_at` (`timestamptz NOT NULL DEFAULT now()`)
- `public.schools` (`id` referenced by `school_id` FK `ON DELETE RESTRICT`)
- `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`) — append-only insert on every admin mutation (`20261125000400`)
- Function invoked: `app_private.is_allowed_registration_email(email_address text) RETURNS boolean` (`20261125000800`).

## Error Handling
- Translates all PostgreSQL errors via `db.MapPGError(err)`:
  - `pgx.ErrNoRows` -> `*db.AppError` `404 not_found` (`"Allowed domain not found"`).
  - `23505` (`allowed_email_domains_domain_key`) -> `409 conflict` (`"Email domain already exists"`).
  - `23503` (invalid `school_id` referencing `public.schools`) -> `422 validation_error` (`"Referenced school does not exist"`).
  - `23514` (`allowed_email_domains_format`) -> `422 validation_error` (`"Invalid email domain format"`).
  - Blank `p.Reason` on admin mutations -> rejected upstream in `AdminService` (`422 validation_error`).
- `IsAllowedRegistrationEmail` returns database errors directly so `AuthHookHandler.BeforeUserCreated` fails closed (`500` hook rejection, never admitting unverified domains during DB outages).

## Config / Env Vars
- None directly; receives `*db.Pool` initialized with `DATABASE_URL` and `DB_REQUIRE_TLS` in `services/identity-catalogue/cmd/server/main.go`.

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `CreateAllowedDomain` persists lowercase domain, writes `public.audit_log` (`entity_type = 'allowed_email_domain'`, `action = 'created'`, non-empty `reason`), and returns `409 conflict` on duplicate domain, `422` on malformed domain (`"@seecs.edu.pk"`, `"localhost"`, `"UPPER.EDU"` if unnormalized), and `422` on nonexistent `school_id`.
  - `IsAllowedRegistrationEmail` returns `true` for active domain (`Student@SEECS.EDU.PK` -> case-insensitive match via `lower(split_part(..., '@', 2))`), `false` for subdomains not explicitly listed (`a@sub.seecs.edu.pk` when only `seecs.edu.pk` is registered, matching exact-domain rule in `20261125000100`), `false` for malformed emails, and `false` immediately after `UpdateAllowedDomain` sets `is_active = false`.
  - `ListActiveAllowedDomains` omits deactivated domains while `ListAllowedDomains` preserves historical deactivated domains for admin management.
