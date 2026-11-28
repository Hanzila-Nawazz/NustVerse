# `services/moderation-search/internal/repository/moderation_repo.go`

## Purpose

Encapsulates all PostgreSQL 17.12 reads, scoped queue queries, transactional moderation decisions, and permanent administrator resource deletions for the `moderation-search` microservice (`MOD1`–`MOD7`, `CHK7`, `ADM3`, `ADM4`, `PER4`, `supabase/migrations/20261125000400_create_moderation.sql`, `20261125000500_create_student_interactions.sql`, `20261125000600_create_notifications.sql`, `20261125000700_create_search.sql`). Enforces programme-course moderation scoping, 72-hour escalation guards, non-self-approval, required change/rejection/deletion reasons, quarantine-safe file metadata projection, and immutable `public.audit_log` recording.

**Architectural & Contradiction Reconciliation**:
- **Canonical repository (`services/moderation-search/internal/repository/moderation_repo.go`)**: Matches `blueprint/CHECKLIST.md`, `services/moderation-search/internal/service/moderation_service.go`, and `services/moderation-search/internal/handler/moderation.go`, superseding the earlier `moderation.go` draft (`pkg/errors`, cursor pagination).
- **Catalogue requests live in `identity-catalogue`**: `catalogue_requests` queue/review queries are owned by `services/identity-catalogue/internal/repository/catalogue_repo.go`, not `ModerationRepo`.
- **Closed-table trust boundary (`docs/database/application-schema.md`)**: Connects via `db.Pool` (`nustverse_backend` least-privilege role executing parameterized SQL and `app_private.*` helpers), never `SUPABASE_SERVICE_ROLE_KEY`.

---

## Imports

```go
import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/nustverse/nustverse/services/pkg/db"
)
```

---

## Exports

```go
package repository

type ModerationQueueItem struct {
	ResourceID       uuid.UUID `json:"resource_id"`
	Title            string    `json:"title"`
	Status           string    `json:"status"`
	UploaderID       uuid.UUID `json:"uploader_id"`
	UploaderName     string    `json:"uploader_name"`
	UploaderYearTag  *string   `json:"uploader_year_tag,omitempty"`
	CourseID         uuid.UUID `json:"course_id"`
	CourseCode       string    `json:"course_code"`
	CourseTitle      string    `json:"course_title"`
	SchoolAbbr       string    `json:"school_abbreviation"`
	TermSeason       *string   `json:"term_season,omitempty"`
	TermYear         *int16    `json:"term_year,omitempty"`
	InstructorName   *string   `json:"instructor_name,omitempty"`
	ResourceTypeName string    `json:"resource_type_name"`
	ContentKind      string    `json:"content_kind"`
	FileCount        int       `json:"file_count"`
	DuplicateCount   int       `json:"duplicate_count"`
	PendingSince     time.Time `json:"pending_since"`
	EscalationAt     time.Time `json:"escalation_at"`
	IsEscalated      bool      `json:"is_escalated"`
	IsOwnUpload      bool      `json:"is_own_upload"`
}

type ModerationQueueFilter struct {
	CourseID *uuid.UUID
	SchoolID *uuid.UUID
	Limit    int
	Offset   int
}

type ModerationFileDetail struct {
	ID                uuid.UUID  `json:"id"`
	Slot              int16      `json:"slot"`
	OriginalName      string     `json:"original_name"`
	ByteSize          int64      `json:"byte_size"`
	StorageProvider   string     `json:"-"`
	StorageContainer  string     `json:"-"`
	ObjectKey         string     `json:"-"`
	StorageState      string     `json:"storage_state"`
	DetectedFormat    *string    `json:"detected_format,omitempty"`
	SHA256            *string    `json:"sha256,omitempty"`
	AntivirusResult   string     `json:"antivirus_result"`
	CheckStatus       string     `json:"check_status"`
	ExtractedPages    int16      `json:"extracted_pages"`
	ExtractedPreview  *string    `json:"extracted_preview,omitempty"`
	DuplicateOfFileID *uuid.UUID `json:"duplicate_of_file_id,omitempty"`
}

type ModerationDuplicateFlag struct {
	CandidateResourceID uuid.UUID `json:"candidate_resource_id"`
	CandidateTitle      string    `json:"candidate_title"`
	CandidateStatus     string    `json:"candidate_status"`
	Similarity          float32   `json:"similarity"`
	CreatedAt           time.Time `json:"created_at"`
}

type ModerationReportItem struct {
	ReporterID   uuid.UUID `json:"reporter_id"`
	ReporterName string    `json:"reporter_name"`
	Reason       string    `json:"reason"`
	CreatedAt    time.Time `json:"created_at"`
}

type ModerationAuditItem struct {
	ID        uuid.UUID       `json:"id"`
	ActorID   *uuid.UUID      `json:"actor_id,omitempty"`
	ActorName *string         `json:"actor_name,omitempty"`
	Action    string          `json:"action"`
	Reason    *string         `json:"reason,omitempty"`
	Details   json.RawMessage `json:"details"`
	CreatedAt time.Time       `json:"created_at"`
}

type ModerationResourceDetail struct {
	ResourceID       uuid.UUID                 `json:"resource_id"`
	Title            string                    `json:"title"`
	Description      *string                   `json:"description,omitempty"`
	Status           string                    `json:"status"`
	UploaderID       uuid.UUID                 `json:"uploader_id"`
	UploaderName     string                    `json:"uploader_name"`
	UploaderYearTag  *string                   `json:"uploader_year_tag,omitempty"`
	OfferingID       uuid.UUID                 `json:"offering_id"`
	CourseID         uuid.UUID                 `json:"course_id"`
	CourseCode       string                    `json:"course_code"`
	CourseTitle      string                    `json:"course_title"`
	SchoolID         uuid.UUID                 `json:"school_id"`
	SchoolAbbr       string                    `json:"school_abbreviation"`
	TermSeason       *string                   `json:"term_season,omitempty"`
	TermYear         *int16                    `json:"term_year,omitempty"`
	InstructorName   *string                   `json:"instructor_name,omitempty"`
	ResourceTypeID   uuid.UUID                 `json:"resource_type_id"`
	ResourceTypeName string                    `json:"resource_type_name"`
	RevisionID       uuid.UUID                 `json:"revision_id"`
	RevisionNumber   int32                     `json:"revision_number"`
	ContentKind      string                    `json:"content_kind"`
	LinkURL          *string                   `json:"link_url,omitempty"`
	Tags             []string                  `json:"tags"`
	Files            []ModerationFileDetail    `json:"files"`
	DuplicateFlags   []ModerationDuplicateFlag `json:"duplicate_flags"`
	Reports          []ModerationReportItem    `json:"reports"`
	AuditHistory     []ModerationAuditItem     `json:"audit_history"`
	PendingSince     *time.Time                `json:"pending_since,omitempty"`
	EscalationAt     *time.Time                `json:"escalation_at,omitempty"`
	IsEscalated      bool                      `json:"is_escalated"`
	IsOwnUpload      bool                      `json:"is_own_upload"`
	PublishedAt      *time.Time                `json:"published_at,omitempty"`
	UpdatedAt        time.Time                 `json:"updated_at"`
}

type HiddenResourceSummary struct {
	ResourceID     uuid.UUID  `json:"resource_id"`
	Title          string     `json:"title"`
	UploaderID     uuid.UUID  `json:"uploader_id"`
	UploaderName   string     `json:"uploader_name"`
	CourseCode     string     `json:"course_code"`
	CourseTitle    string     `json:"course_title"`
	ReportCount    int64      `json:"report_count"`
	LastHideReason *string    `json:"last_hide_reason,omitempty"`
	HiddenAt       *time.Time `json:"hidden_at,omitempty"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

type StorageObjectRef struct {
	Provider  string
	Container string
	ObjectKey string
	State     string
}

type ModerationRepository interface {
	ListQueue(ctx context.Context, actorID uuid.UUID, isAdmin bool, filter ModerationQueueFilter) ([]ModerationQueueItem, int64, error)
	ListEscalatedQueue(ctx context.Context, limit, offset int) ([]ModerationQueueItem, int64, error)
	GetModerationDetail(ctx context.Context, actorID uuid.UUID, isAdmin bool, resourceID uuid.UUID) (ModerationResourceDetail, error)
	ReviewResource(ctx context.Context, actorID, resourceID uuid.UUID, decision string, reason *string) error
	ListHiddenResources(ctx context.Context, limit, offset int) ([]HiddenResourceSummary, int64, error)
	PermanentlyDeleteResource(ctx context.Context, actorID, resourceID uuid.UUID, reason string) ([]StorageObjectRef, error)
}

type ModerationRepo struct {
	pool *db.Pool
}

func NewModerationRepo(pool *db.Pool) *ModerationRepo

func (r *ModerationRepo) ListQueue(ctx context.Context, actorID uuid.UUID, isAdmin bool, filter ModerationQueueFilter) ([]ModerationQueueItem, int64, error)
func (r *ModerationRepo) ListEscalatedQueue(ctx context.Context, limit, offset int) ([]ModerationQueueItem, int64, error)
func (r *ModerationRepo) GetModerationDetail(ctx context.Context, actorID uuid.UUID, isAdmin bool, resourceID uuid.UUID) (ModerationResourceDetail, error)
func (r *ModerationRepo) ReviewResource(ctx context.Context, actorID, resourceID uuid.UUID, decision string, reason *string) error
func (r *ModerationRepo) ListHiddenResources(ctx context.Context, limit, offset int) ([]HiddenResourceSummary, int64, error)
func (r *ModerationRepo) PermanentlyDeleteResource(ctx context.Context, actorID, resourceID uuid.UUID, reason string) ([]StorageObjectRef, error)
```

---

## Connections to Other Files

| File | Relationship |
|---|---|
| `services/pkg/db/postgres.go` | Provides `*db.Pool`, `WithReadTx`, `WithTx`, `MapPGError`, and `*db.AppError` |
| `services/moderation-search/internal/service/moderation_service.go` | Declares / consumes `ModerationRepository` and DTOs; deletes returned `[]StorageObjectRef` via `services/pkg/storage/storage.go` |
| `services/moderation-search/internal/handler/moderation.go` | Serializes `ModerationQueueItem`, `ModerationResourceDetail`, and `HiddenResourceSummary` JSON responses |
| `services/moderation-search/cmd/server/main.go` | Instantiates `repository.NewModerationRepo(pool)` at startup |
| `frontend/src/lib/api/types.ts` | Mirrors JSON tags on `ModerationQueueItem`, `ModerationResourceDetail`, `ModerationFileDetail`, `ModerationDuplicateFlag`, `ModerationReportItem`, `ModerationAuditItem`, and `HiddenResourceSummary` |
| `supabase/migrations/20261125000400_create_moderation.sql` | Source of `moderation_queue`, `audit_log`, `app_private.can_moderate_course`, and `app_private.review_resource` |

---

## Endpoints / Logic Owned

*(Repository layer — owns no HTTP routes directly; backs `/api/v1/moderation/*` and `/api/v1/admin/{moderation/escalated,resources/hidden,resources/{id}}`.)*

- **`ListQueue` (`MOD1`, `MOD2`, `MOD7`, `PER4`)**:
  - Executes inside `r.pool.WithReadTx`, querying `public.moderation_queue q` joined to `public.resources r`, `public.profile_directory pd`, `public.course_offerings o`, `public.courses c`, `public.schools s`, `LEFT JOIN public.terms t`, `LEFT JOIN public.instructors i`, `public.resource_types rt`, and `public.resource_revisions rv`, plus lateral counts over `public.resource_files` and `public.resource_duplicate_flags`.
  - When `isAdmin == false`:
    - Restricts visibility with `app_private.can_moderate_course($1, q.course_id)` (checking `public.moderator_scopes` joined to `public.programme_courses`; `moderator_scopes.admission_year` is recorded on appointments and does not filter uploaded papers per `PROJECT_CONTEXT.md` and `application-schema.md`).
    - Filters `q.escalation_at > now()` because `app_private.review_resource` blocks non-admin review once `escalation_at <= now()`.
  - Applies optional parameterized predicates for `filter.CourseID` (`q.course_id = $...`) and `filter.SchoolID` (`c.school_id = $...`).
  - Computes `IsEscalated = (q.escalation_at <= now())` and `IsOwnUpload = (r.uploader_id = $1)` (`MOD4`).
  - Orders strictly by `q.pending_since ASC, q.resource_id ASC` (`MOD2` oldest pending first) with `LIMIT $n OFFSET $m`, returning `count(*) OVER()` (with separate count fallback if `offset > 0` yields zero rows) and non-nil `[]ModerationQueueItem{}`.
- **`ListEscalatedQueue` (`MOD7`, `PER4`)**:
  - Runs inside `r.pool.WithReadTx` over `public.moderation_queue q` with `WHERE q.escalation_at <= now()` (`> 72h` per `public.platform_settings.moderation_escalation_hours`), ordered by `q.pending_since ASC, q.resource_id ASC`. Returns `[]ModerationQueueItem{}` and total count.
- **`GetModerationDetail` (`CHK7`, `MOD3`, `MOD6`)**:
  - Runs inside `r.pool.WithReadTx`.
  - Fetches the header row from `public.resources r` joined to `profile_directory`, `course_offerings`, `courses`, `schools`, `terms`, `instructors`, `resource_types`, `resource_revisions`, and `platform_settings` (`WHERE r.id = $1 AND r.status <> 'draft'` so incomplete drafts lacking `offering_id`/`resource_type_id`/`current_revision_id` return `404 not_found` rather than failing `uuid.UUID` scans).
  - Verifies `isAdmin || app_private.can_moderate_course(actorID, header.CourseID)` (`SELECT app_private.can_moderate_course($1, $2)` when `!isAdmin`), returning `*db.AppError{HTTPStatus: http.StatusForbidden, Code: "forbidden", Message: "Moderator scope required"}` if out of scope.
  - Hydrates:
    1. `Tags`: `SELECT t.name FROM public.resource_tags rt JOIN public.tags t ON t.id = rt.tag_id WHERE rt.resource_id = $1 ORDER BY t.name ASC`.
    2. `Files`: `SELECT id, slot, original_name, byte_size, storage_provider, storage_container, object_key, storage_state, detected_format, sha256, antivirus_result, check_status, extracted_pages, nullif(left(extracted_text, 2000), '') AS extracted_preview, duplicate_of_file_id FROM public.resource_files WHERE revision_id = $1 ORDER BY slot ASC` (`StorageProvider`, `StorageContainer`, `ObjectKey` carry `json:"-"` and quarantine URLs are never signed per `CHK7`).
    3. `DuplicateFlags`: `public.resource_duplicate_flags df JOIN public.resources cr ON cr.id = df.candidate_resource_id WHERE df.resource_id = $1 ORDER BY df.similarity DESC, df.created_at DESC`.
    4. `Reports`: `public.resource_reports rr JOIN public.profile_directory pd ON pd.id = rr.user_id WHERE rr.resource_id = $1 ORDER BY rr.created_at DESC`.
    5. `AuditHistory`: `SELECT a.id, a.actor_id, pd.display_name, a.action, a.reason, a.details, a.created_at FROM public.audit_log a LEFT JOIN public.profile_directory pd ON pd.id = a.actor_id WHERE a.entity_type = 'resource' AND a.entity_id = $1 ORDER BY a.created_at DESC, a.id DESC`.
  - Computes `IsEscalated` (`escalation_at != nil && !escalation_at.After(now)` for `pending_review`) and `IsOwnUpload` (`uploader_id == actorID`).
- **`ReviewResource` (`MOD3`–`MOD6`)**:
  - Executes `SELECT app_private.review_resource($1, $2, $3, $4)` inside `r.pool.WithTx`.
  - PostgreSQL atomically locks `public.resources FOR UPDATE`, verifies `is_admin OR can_moderate_course(actor, course)`, checks legal state transitions (`pending_review -> published|changes_requested|rejected`, `published -> hidden|archived`, `hidden -> published|archived`), blocks self-approval (`actor = r.uploader_id`), blocks non-admin restoration of `hidden` or review of escalated `pending_review` items, requires non-empty `reason` for `changes_requested` and `rejected`, updates `resources.status` (firing triggers `resources_outbox` and `resources_search`), and inserts into `public.audit_log`.
- **`ListHiddenResources` (`ADM3`, `MOD5`, `PER4`)**:
  - Runs inside `r.pool.WithReadTx` querying `public.resources r` with `WHERE r.status = 'hidden'`, joined to `profile_directory`, `course_offerings`, `courses`, lateral `count(*)` from `public.resource_reports`, and `LEFT JOIN LATERAL (SELECT reason, created_at FROM public.audit_log WHERE entity_type = 'resource' AND entity_id = r.id AND action = 'hidden' ORDER BY created_at DESC, id DESC LIMIT 1) al ON true`, ordered by `r.updated_at DESC, r.id DESC`.
- **`PermanentlyDeleteResource` (`ADM3`, `MOD6`)**:
  - Runs inside `r.pool.WithTx`:
    1. Locks `SELECT id, uploader_id, title, status FROM public.resources WHERE id = $1 FOR UPDATE` (`404 not_found` on `pgx.ErrNoRows`).
    2. Queries all `public.resource_files rf JOIN public.resource_revisions rv ON rv.id = rf.revision_id WHERE rv.resource_id = $1 AND rf.storage_state <> 'deleted'` into `[]StorageObjectRef`.
    3. Inserts immutable `public.audit_log` row (`actor_id = actorID`, `entity_type = 'resource'`, `entity_id = resourceID`, `action = 'permanently_deleted'`, `reason = reason`, `details` JSON containing `previous_status`, `uploader_id`, `title`, and `file_count`) **before** deleting the resource row.
    4. Executes `DELETE FROM public.resources WHERE id = $1` (deferrable `resources_current_revision_fk` resolves at statement/commit; cascades `resource_revisions`, `resource_files`, `upload_sessions`, `resource_tags`, `resource_submissions`, `file_check_jobs`, `file_hash_claims`, `resource_duplicate_flags`, `bookmarks`, `helpful_votes`, `resource_reports`, `resource_downloads`, `resource_search_documents`, and sets `catalogue_requests.resource_id = NULL`).
    5. Returns `[]StorageObjectRef` for post-commit cleanup in `ModerationService`.

---

## DB Tables & Columns Touched

| Table / View / Function | Columns / Signature | Operations |
|---|---|---|
| `public.moderation_queue` (view) | `resource_id`, `course_id`, `pending_since`, `escalation_at` | SELECT |
| `public.resources` | `id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `pending_since`, `published_at`, `updated_at` | SELECT, UPDATE (via `review_resource`), DELETE |
| `public.resource_revisions` | `id`, `resource_id`, `revision_number`, `content_kind`, `link_url` | SELECT, CASCADE DELETE |
| `public.resource_files` | `id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id` | SELECT, CASCADE DELETE |
| `public.resource_tags` / `public.tags` | `resource_id`, `tag_id` / `id`, `name` | SELECT, CASCADE DELETE (`resource_tags`) |
| `public.resource_duplicate_flags` | `resource_id`, `candidate_resource_id`, `similarity`, `created_at` | SELECT, CASCADE DELETE |
| `public.resource_reports` | `user_id`, `resource_id`, `reason`, `created_at` | SELECT, CASCADE DELETE |
| `public.audit_log` | `id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at` | SELECT, INSERT (append-only) |
| `public.profile_directory` (view) | `id`, `display_name`, `year_tag` | SELECT |
| `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types` | `id`, `course_id`, `school_id`, `term_id`, `instructor_id`, `code`, `title`, `abbreviation`, `season`, `year`, `name` | SELECT |
| `public.moderator_scopes`, `public.programme_courses`, `public.platform_settings` | `user_id`, `programme_id`, `course_id`, `moderation_escalation_hours` | SELECT (via `can_moderate_course` & `moderation_queue`) |
| `public.event_outbox`, `public.resource_search_documents` | Triggered automatically by `resources_outbox` and `resources_search` on `review_resource`, and `ON DELETE CASCADE` on `resources` | Trigger / Cascade |
| `app_private.review_resource` | `(uuid, uuid, text, text) -> void` | SELECT (RPC) |
| `app_private.can_moderate_course` | `(uuid, uuid) -> boolean` | SELECT (RPC) |

---

## Error Handling

- Every PostgreSQL error passes through `db.MapPGError(err)` (`services/pkg/db/postgres.go`):
  - `pgx.ErrNoRows` / `P0002` -> `404 not_found`
  - `42501` (`"Moderator scope required"`, `"Review requires a different eligible reviewer"`) -> `403 forbidden`
  - `P0001` (`"Invalid review decision"`, `"A reason is required"`) -> `422 validation_error`
  - `40001` / `40P01` -> `503 service_unavailable` (`Retryable: true`)
- `GetModerationDetail` returns explicit `403 forbidden` when `!isAdmin && !canModerateCourse`, and `404 not_found` when the resource does not exist or is still a `draft`.
- Slice results (`ListQueue`, `ListEscalatedQueue`, `ListHiddenResources`, and detail sub-slices) are normalized to empty non-nil slices (`[]T{}`).

---

## Config / Env Vars

- None directly; uses `*db.Pool` configured via `DATABASE_URL` (`nustverse_backend` role) at service startup in `services/moderation-search/cmd/server/main.go`.

---

## Test Notes

- Integration tests (`moderation_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `ListQueue` orders strictly `pending_since ASC, resource_id ASC`, excludes out-of-scope courses for non-admin moderators, excludes `escalation_at <= now()` items for non-admin moderators, and exposes them in `ListEscalatedQueue`.
  - `GetModerationDetail` returns `403 forbidden` for out-of-scope moderators, `404 not_found` for `draft` resources, truncates `extracted_preview` to 2,000 characters, and never returns storage credentials or presigned URLs.
  - `ReviewResource` updates `resources.status`, writes `audit_log`, `event_outbox`, and `resource_search_documents`, rejects self-approval (`403`), rejects `changes_requested`/`rejected` without a reason (`422`), and rejects non-admin restoration of `hidden` resources (`403`).
  - `ListHiddenResources` captures both moderator-hidden and 3-report auto-hidden (`actor_id IS NULL`) resources with accurate `report_count` and `last_hide_reason`.
  - `PermanentlyDeleteResource` deletes `resources` + cascades revisions/files/interactions/search documents, preserves the `permanently_deleted` row in `audit_log`, and returns `[]StorageObjectRef` for non-deleted files.
