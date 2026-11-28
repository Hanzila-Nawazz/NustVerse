# `services/resource/internal/repository/resource_repo.go`

## Purpose
Encapsulates all PostgreSQL 17.12 persistence and transactional `app_private.*` helper calls for student resource authoring, drafts, revisions, signed upload sessions, daily upload quota tracking, idempotent submissions, owner metadata edits, and published resource detail/related-item queries (`UPL1-8`, `RES1`, `RES7`, `SEC5`, `SEC6`, `SEC7`, `supabase/migrations/20261125000100`, `20261125000300`, `20261125000800`, `20261125001000`, `20261125001100`). Uses parameterized SQL via `db.Pool` (`nustverse_backend` least-privilege role) and delegates error translation to `db.MapPGError`.

**Architectural & Contradiction Reconciliation**:
- **Canonical repository (`services/resource/internal/repository/resource_repo.go`)**: Supersedes the earlier thin-stub `services/resource/internal/repository/resource.go` and `file.go` (`blueprint/CHECKLIST.md`, `services/resource/cmd/server/main.go`).
- **Unified replacement flow (`20261125000800`, `docs/database/application-schema.md`)**: `CreateRevision` on non-draft resources (`published`, `changes_requested`, `rejected`, `check_failed`, `archived`) leaves `resources.current_revision_id` and `resources.status` untouched while files upload; `SubmitResource` calls `app_private.submit_resource(actor_id, resource_uuid, request_key, revision_uuid)` to atomically swap `current_revision_id` and transition `status = 'processing'` (`resources_state_guard` invariant).
- **Draft-excluding `GetResourceDetail` (`20261125000300`)**: Excludes `status = 'draft'` from `GetResourceDetail` (because draft `offering_id`, `resource_type_id`, `title`, and `current_revision_id` are nullable); draft/owner management always uses `GetContributionForOwner`.

## Imports
```go
import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/nustverse/nustverse/services/pkg/db"
)
```

## Exports
```go
package repository

type TagRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

type ResourceFileView struct {
	ID                uuid.UUID  `json:"id"`
	RevisionID        uuid.UUID  `json:"revision_id"`
	Slot              int16      `json:"slot"`
	OriginalName      string     `json:"original_name"`
	ByteSize          int64      `json:"byte_size"`
	StorageProvider   string     `json:"-"`
	StorageContainer  string     `json:"-"`
	ObjectKey         string     `json:"-"`
	StorageState      string     `json:"storage_state"`
	UploadCompletedAt *time.Time `json:"upload_completed_at,omitempty"`
	DetectedFormat    *string    `json:"detected_format,omitempty"`
	SHA256            *string    `json:"sha256,omitempty"`
	AntivirusResult   string     `json:"antivirus_result"`
	CheckStatus       string     `json:"check_status"`
	ExtractedPages    int16      `json:"extracted_pages"`
	DuplicateOfFileID *uuid.UUID `json:"duplicate_of_file_id,omitempty"`
	CreatedAt         time.Time  `json:"created_at"`
}

type ResourceRevisionView struct {
	ID                       uuid.UUID          `json:"id"`
	ResourceID               uuid.UUID          `json:"resource_id"`
	RevisionNumber           int32              `json:"revision_number"`
	ContentKind              string             `json:"content_kind"` // "files" | "link"
	LinkURL                  *string            `json:"link_url,omitempty"`
	SharingRightsConfirmedAt *time.Time         `json:"sharing_rights_confirmed_at,omitempty"`
	CheckStatus              string             `json:"check_status"` // "pending" | "running" | "passed" | "failed"
	CheckJobState            *string            `json:"check_job_state,omitempty"`
	CheckLastError           *string            `json:"check_last_error,omitempty"`
	Files                    []ResourceFileView `json:"files"`
	CreatedAt                time.Time          `json:"created_at"`
}

type LinkedCatalogueRequest struct {
	ID           uuid.UUID  `json:"id"`
	Kind         string     `json:"kind"` // "course" | "instructor" | "term" | "resource_type"
	ProposedName string     `json:"proposed_name"`
	ProposedCode *string    `json:"proposed_code,omitempty"`
	Status       string     `json:"status"` // "pending_moderator" | "pending_admin" | "approved" | "rejected"
	ReviewReason *string    `json:"review_reason,omitempty"`
	ResolvedID   *uuid.UUID `json:"resolved_id,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	ReviewedAt   *time.Time `json:"reviewed_at,omitempty"`
}

type DuplicateFlagView struct {
	CandidateResourceID uuid.UUID `json:"candidate_resource_id"`
	CandidateTitle      string    `json:"candidate_title"`
	Similarity          float32   `json:"similarity"`
}

type ContributionSummary struct {
	ID               uuid.UUID  `json:"id"`
	Title            *string    `json:"title,omitempty"`
	Status           string     `json:"status"`
	CourseCode       *string    `json:"course_code,omitempty"`
	CourseTitle      *string    `json:"course_title,omitempty"`
	ResourceTypeName *string    `json:"resource_type_name,omitempty"`
	UpdatedAt        time.Time  `json:"updated_at"`
	PublishedAt      *time.Time `json:"published_at,omitempty"`
}

type ContributionDetail struct {
	ID                uuid.UUID                `json:"id"`
	UploaderID        uuid.UUID                `json:"uploader_id"`
	OfferingID        *uuid.UUID               `json:"offering_id,omitempty"`
	ResourceTypeID    *uuid.UUID               `json:"resource_type_id,omitempty"`
	Title             *string                  `json:"title,omitempty"`
	Description       *string                  `json:"description,omitempty"`
	Status            string                   `json:"status"`
	CurrentRevisionID *uuid.UUID               `json:"current_revision_id,omitempty"`
	FirstSubmittedAt  *time.Time               `json:"first_submitted_at,omitempty"`
	PendingSince      *time.Time               `json:"pending_since,omitempty"`
	PublishedAt       *time.Time               `json:"published_at,omitempty"`
	CreatedAt         time.Time                `json:"created_at"`
	UpdatedAt         time.Time                `json:"updated_at"`
	Tags              []TagRef                 `json:"tags"`
	CurrentRevision   *ResourceRevisionView    `json:"current_revision,omitempty"`
	Revisions         []ResourceRevisionView   `json:"revisions"`
	CatalogueRequests []LinkedCatalogueRequest `json:"catalogue_requests"`
	DuplicateFlags    []DuplicateFlagView      `json:"duplicate_flags,omitempty"`
	LastReviewAction  *string                  `json:"last_review_action,omitempty"`
	LastReviewReason  *string                  `json:"last_review_reason,omitempty"`
}

type ResourceDetail struct {
	ID               uuid.UUID          `json:"id"`
	Title            string             `json:"title"`
	Description      *string            `json:"description,omitempty"`
	Status           string             `json:"status"`
	UploaderID       uuid.UUID          `json:"uploader_id"`
	UploaderName     string             `json:"uploader_name"`
	UploaderYearTag  *string            `json:"uploader_year_tag,omitempty"`
	OfferingID       uuid.UUID          `json:"offering_id"`
	CourseID         uuid.UUID          `json:"course_id"`
	CourseCode       string             `json:"course_code"`
	CourseTitle      string             `json:"course_title"`
	SchoolID         uuid.UUID          `json:"school_id"`
	SchoolAbbr       string             `json:"school_abbreviation"`
	TermID           *uuid.UUID         `json:"term_id,omitempty"`
	TermSeason       *string            `json:"term_season,omitempty"`
	TermYear         *int16             `json:"term_year,omitempty"`
	InstructorID     *uuid.UUID         `json:"instructor_id,omitempty"`
	InstructorName   *string            `json:"instructor_name,omitempty"`
	ResourceTypeID   uuid.UUID          `json:"resource_type_id"`
	ResourceTypeName string             `json:"resource_type_name"`
	ContentKind      string             `json:"content_kind"`
	LinkURL          *string            `json:"link_url,omitempty"`
	Files            []ResourceFileView `json:"files"`
	Tags             []TagRef           `json:"tags"`
	HelpfulCount     int64              `json:"helpful_count"`
	BookmarkCount    int64              `json:"bookmark_count"`
	DownloadCount    int64              `json:"download_count"`
	IsBookmarked     bool               `json:"is_bookmarked"`
	HasVotedHelpful  bool               `json:"has_voted_helpful"`
	HasReported      bool               `json:"has_reported"`
	IsOwner          bool               `json:"is_owner"`
	PublishedAt      *time.Time         `json:"published_at,omitempty"`
	UpdatedAt        time.Time          `json:"updated_at"`
}

type RelatedResource struct {
	ID               uuid.UUID `json:"id"`
	Title            string    `json:"title"`
	ResourceTypeName string    `json:"resource_type_name"`
	TermSeason       *string   `json:"term_season,omitempty"`
	TermYear         *int16    `json:"term_year,omitempty"`
	InstructorName   *string   `json:"instructor_name,omitempty"`
	HelpfulCount     int64     `json:"helpful_count"`
	PublishedAt      time.Time `json:"published_at"`
}

type UploadQuotaStatus struct {
	UsedToday      int32  `json:"used_today"`
	DailyLimit     int32  `json:"daily_limit"`
	RemainingToday int32  `json:"remaining_today"`
	Timezone       string `json:"timezone"`
	UploadDate     string `json:"upload_date"` // YYYY-MM-DD in upload_timezone
}

type CreateDraftParams struct {
	UploaderID     uuid.UUID
	OfferingID     *uuid.UUID
	ResourceTypeID *uuid.UUID
	Title          *string
	Description    *string
	TagIDs         []uuid.UUID
}

type UpdateDraftParams struct {
	UploaderID     uuid.UUID
	ResourceID     uuid.UUID
	OfferingID     *uuid.UUID
	ResourceTypeID *uuid.UUID
	Title          *string
	Description    *string
	TagIDs         []uuid.UUID
}

type CreateRevisionParams struct {
	UploaderID           uuid.UUID
	ResourceID           uuid.UUID
	ContentKind          string // "files" | "link"
	LinkURL              *string
	ConfirmSharingRights bool
}

type CreateUploadSessionParams struct {
	UploaderID       uuid.UUID
	ResourceID       uuid.UUID
	RevisionID       uuid.UUID
	Slot             int16
	OriginalName     string
	ByteSize         int64
	StorageProvider  string
	StorageContainer string
	ObjectKey        string
	TTL              time.Duration
}

type UploadSessionRecord struct {
	SessionID  uuid.UUID `json:"session_id"`
	FileID     uuid.UUID `json:"file_id"`
	RevisionID uuid.UUID `json:"revision_id"`
	Slot       int16     `json:"slot"`
	ObjectKey  string    `json:"-"`
	ExpiresAt  time.Time `json:"expires_at"`
}

type FileStorageRef struct {
	FileID           uuid.UUID
	RevisionID       uuid.UUID
	ResourceID       uuid.UUID
	OriginalName     string
	ExpectedBytes    int64
	StorageProvider  string
	StorageContainer string
	ObjectKey        string
	StorageState     string
	CheckStatus      string
	DetectedFormat   *string
}

type ResourceRepository interface {
	GetUploadQuota(ctx context.Context, userID uuid.UUID) (UploadQuotaStatus, error)
	ListContributionsByUploader(ctx context.Context, uploaderID uuid.UUID, status *string, limit, offset int) ([]ContributionSummary, int64, error)
	GetContributionForOwner(ctx context.Context, uploaderID, resourceID uuid.UUID) (ContributionDetail, error)
	CreateDraft(ctx context.Context, p CreateDraftParams) (ContributionDetail, error)
	UpdateDraft(ctx context.Context, p UpdateDraftParams) (ContributionDetail, error)
	DeleteDraft(ctx context.Context, uploaderID, resourceID uuid.UUID) ([]FileStorageRef, error)
	EditContributionMetadata(ctx context.Context, actorID, resourceID uuid.UUID, title string, description *string, tagIDs []uuid.UUID) (ContributionDetail, error)
	CreateRevision(ctx context.Context, p CreateRevisionParams) (ResourceRevisionView, error)
	CreateUploadSession(ctx context.Context, p CreateUploadSessionParams) (UploadSessionRecord, error)
	GetFileForUploadCompletion(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID) (FileStorageRef, error)
	MarkFileUploadCompleted(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID, actualSize int64) (ResourceFileView, error)
	RemoveDraftFile(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID) (FileStorageRef, error)
	SubmitResource(ctx context.Context, actorID, resourceID, idempotencyKey uuid.UUID, revisionID *uuid.UUID) (uuid.UUID, error)
	HasOpenCatalogueRequest(ctx context.Context, resourceID uuid.UUID) (bool, error)
	GetResourceDetail(ctx context.Context, actorID, resourceID uuid.UUID, includeUnpublishedForPrivileged bool) (ResourceDetail, error)
	ListRelatedResources(ctx context.Context, resourceID uuid.UUID, limit int) ([]RelatedResource, error)
}

type ResourceRepo struct {
	pool *db.Pool
}

func NewResourceRepo(pool *db.Pool) *ResourceRepo

func (r *ResourceRepo) GetUploadQuota(ctx context.Context, userID uuid.UUID) (UploadQuotaStatus, error)
func (r *ResourceRepo) ListContributionsByUploader(ctx context.Context, uploaderID uuid.UUID, status *string, limit, offset int) ([]ContributionSummary, int64, error)
func (r *ResourceRepo) GetContributionForOwner(ctx context.Context, uploaderID, resourceID uuid.UUID) (ContributionDetail, error)
func (r *ResourceRepo) CreateDraft(ctx context.Context, p CreateDraftParams) (ContributionDetail, error)
func (r *ResourceRepo) UpdateDraft(ctx context.Context, p UpdateDraftParams) (ContributionDetail, error)
func (r *ResourceRepo) DeleteDraft(ctx context.Context, uploaderID, resourceID uuid.UUID) ([]FileStorageRef, error)
func (r *ResourceRepo) EditContributionMetadata(ctx context.Context, actorID, resourceID uuid.UUID, title string, description *string, tagIDs []uuid.UUID) (ContributionDetail, error)
func (r *ResourceRepo) CreateRevision(ctx context.Context, p CreateRevisionParams) (ResourceRevisionView, error)
func (r *ResourceRepo) CreateUploadSession(ctx context.Context, p CreateUploadSessionParams) (UploadSessionRecord, error)
func (r *ResourceRepo) GetFileForUploadCompletion(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID) (FileStorageRef, error)
func (r *ResourceRepo) MarkFileUploadCompleted(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID, actualSize int64) (ResourceFileView, error)
func (r *ResourceRepo) RemoveDraftFile(ctx context.Context, uploaderID, resourceID, revisionID, fileID uuid.UUID) (FileStorageRef, error)
func (r *ResourceRepo) SubmitResource(ctx context.Context, actorID, resourceID, idempotencyKey uuid.UUID, revisionID *uuid.UUID) (uuid.UUID, error)
func (r *ResourceRepo) HasOpenCatalogueRequest(ctx context.Context, resourceID uuid.UUID) (bool, error)
func (r *ResourceRepo) GetResourceDetail(ctx context.Context, actorID, resourceID uuid.UUID, includeUnpublishedForPrivileged bool) (ResourceDetail, error)
func (r *ResourceRepo) ListRelatedResources(ctx context.Context, resourceID uuid.UUID, limit int) ([]RelatedResource, error)
```

Internal helpers:
```go
func replaceDraftTags(ctx context.Context, tx pgx.Tx, resourceID uuid.UUID, tagIDs []uuid.UUID) error
func loadContributionDetail(ctx context.Context, q db.Querier, resourceID uuid.UUID) (ContributionDetail, error)
func scanResourceFileView(row pgx.Row) (ResourceFileView, error)
```

## Connections to Other Files
| File | Relationship |
|---|---|
| `services/pkg/db/postgres.go` | Provides `*db.Pool`, `WithTx`, `WithReadTx`, `MapPGError`, `db.Querier`, and `*db.AppError` |
| `services/resource/internal/service/upload_service.go` | Consumes `ResourceRepository` (`GetUploadQuota`, `ListContributionsByUploader`, `GetContributionForOwner`, `CreateDraft`, `UpdateDraft`, `DeleteDraft`, `EditContributionMetadata`, `CreateRevision`, `CreateUploadSession`, `GetFileForUploadCompletion`, `MarkFileUploadCompleted`, `RemoveDraftFile`, `SubmitResource`, `HasOpenCatalogueRequest`) |
| `services/resource/internal/service/resource_service.go` | Consumes `ResourceRepository` (`GetResourceDetail`, `ListRelatedResources`) |
| `services/resource/cmd/server/main.go` | Instantiates `repository.NewResourceRepo(pool)` at service startup |
| `services/pkg/storage/storage.go` | Supplies `Provider()`, `ContainerName(BucketQuarantine)`, and sanitized `ObjectKey` persisted in `public.resource_files` |
| `services/worker-file-check/internal/repository/check_repo.go` | Consumes `file_check_jobs`, `resource_revisions`, `resource_files`, and `resource_duplicate_flags` created/updated here |
| `frontend/src/lib/api/types.ts` | Mirrors JSON tags on `TagRef`, `ResourceFileView`, `ResourceRevisionView`, `LinkedCatalogueRequest`, `DuplicateFlagView`, `ContributionSummary`, `ContributionDetail`, `ResourceDetail`, `RelatedResource`, `UploadQuotaStatus`, and `UploadSessionRecord` |

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; backs all `/api/v1/me/{upload-quota,resources}`, `/api/v1/resources/drafts`, `/api/v1/resources/{id}/{manage,draft,metadata,revisions,submit}`, `/api/v1/resources/{id}`, and `/api/v1/resources/{id}/related` endpoints.)*

- **Quota & Contribution Listing (`GetUploadQuota`, `ListContributionsByUploader`, `GetContributionForOwner`, `UPL5`, `UPL6`, `UPL8`)**:
  - `GetUploadQuota`: runs inside `WithReadTx`, reading `public.platform_settings` (`daily_upload_limit`, `upload_timezone`) left-joined with `public.upload_daily_usage` for `(user_id, timezone(cfg.upload_timezone, now())::date)`:
    ```sql
    SELECT coalesce(u.submission_count, 0)::int,
           cfg.daily_upload_limit,
           greatest(0, cfg.daily_upload_limit - coalesce(u.submission_count, 0))::int,
           cfg.upload_timezone,
           to_char(timezone(cfg.upload_timezone, now())::date, 'YYYY-MM-DD')
    FROM public.platform_settings cfg
    LEFT JOIN public.upload_daily_usage u
      ON u.user_id = $1 AND u.upload_date = timezone(cfg.upload_timezone, now())::date;
    ```
  - `ListContributionsByUploader`: runs inside `WithReadTx` (single snapshot for total count + page), `LEFT JOIN`ing `course_offerings`, `courses`, and `resource_types` (required because `draft` rows allow `NULL` `offering_id` and `resource_type_id`), filtering optional `status`, ordered `r.updated_at DESC, r.id DESC` with `LIMIT $n OFFSET $m`, normalizing empty results to `[]ContributionSummary{}`.
  - `GetContributionForOwner`: runs inside `WithReadTx`; fetches `public.resources WHERE id = $1 AND uploader_id = $2` (`404 not_found` on `pgx.ErrNoRows`), then calls `loadContributionDetail` to hydrate:
    - `Tags`: `public.resource_tags rt JOIN public.tags t ON t.id = rt.tag_id ORDER BY t.name ASC`
    - `Revisions`: `public.resource_revisions rv LEFT JOIN public.file_check_jobs j ON j.revision_id = rv.id ORDER BY rv.revision_number DESC` with nested `Files` (`public.resource_files ORDER BY slot ASC`) and sets `CurrentRevision` pointer when `current_revision_id` matches
    - `CatalogueRequests`: `public.catalogue_requests` (`id`, `kind`, `proposed_name`, `proposed_code`, `status`, `review_reason`, `COALESCE(resolved_course_id, resolved_instructor_id, resolved_term_id, resolved_resource_type_id) AS resolved_id`, `created_at`, `reviewed_at`) ordered `created_at ASC` (`20261125001100`)
    - `DuplicateFlags`: `public.resource_duplicate_flags df JOIN public.resources cr ON cr.id = df.candidate_resource_id ORDER BY df.similarity DESC`
    - `LastReviewAction` / `LastReviewReason`: latest row from `public.audit_log WHERE entity_type = 'resource' AND entity_id = $1 AND action IN ('changes_requested', 'rejected', 'hidden', 'archived', 'check_failed') ORDER BY created_at DESC, id DESC LIMIT 1`.
- **Draft Authoring (`CreateDraft`, `UpdateDraft`, `DeleteDraft`, `UPL1`, `UPL5`, `UPL6`)**:
  - `CreateDraft`: runs inside `WithTx`; if `p.ResourceTypeID != nil`, verifies `EXISTS (SELECT 1 FROM public.resource_types WHERE id = $1 AND is_active)` (`422` if inactive); inserts into `public.resources (uploader_id, offering_id, resource_type_id, title, description, status)` with `status = 'draft'` (trigger `resources_state_guard` requires `'draft'`), calls `replaceDraftTags`, and returns `loadContributionDetail`.
  - `UpdateDraft`: runs inside `WithTx`; locks `SELECT uploader_id, status FROM public.resources WHERE id = $1 FOR UPDATE` (`404` on `pgx.ErrNoRows`), returns `403 forbidden` if `uploader_id != p.UploaderID`, returns `409 conflict` if `status NOT IN ('draft', 'changes_requested')` (published metadata edits must use `EditContributionMetadata`, keeping `offering_id`/`resource_type_id` immutable once submitted), validates active `resource_type_id` if non-nil, updates `offering_id`, `resource_type_id`, `title`, `description` (PostgreSQL `resources_check` continues enforcing non-null offering/type/5..120-char title when `status = 'changes_requested'`), replaces `resource_tags` via `replaceDraftTags`, and returns `loadContributionDetail`.
  - `replaceDraftTags`: deletes removed tags (`DELETE FROM public.resource_tags WHERE resource_id = $1 AND tag_id <> ALL($2)` or all when empty), then validates `len(tagIDs) <= 5` and `SELECT count(*) FROM public.tags WHERE id = ANY($1) AND is_active` matches `len(tagIDs)` (`422 validation_error` otherwise) before inserting new rows (also guarded by `resource_tags_limit` trigger).
  - `DeleteDraft`: runs inside `WithTx`; locks `public.resources WHERE id = $1 FOR UPDATE` (`404` if missing), checks `uploader_id == uploaderID` (`403` otherwise) and `status == 'draft' && first_submitted_at == nil` (`409 conflict` `"Only unsubmitted drafts can be deleted"` otherwise), queries all `FileStorageRef` rows across its revisions (`JOIN public.resource_revisions`) where `storage_state <> 'deleted'`, executes `DELETE FROM public.resources WHERE id = $1` (cascading revisions, files, and upload sessions, and setting `catalogue_requests.resource_id = NULL`), and returns `[]FileStorageRef` for post-commit quarantine blob cleanup in `UploadService`.
- **Owner Metadata Edits (`EditContributionMetadata`, `UPL7`, `20261125001000`)**:
  - Runs inside `WithTx`: executes `SELECT app_private.edit_contribution($1, $2, $3, $4, $5)` (`actorID`, `resourceID`, `title`, `description`, `tagIDs`).
  - Preserves `status` (allowed in `'draft'`, `'published'`, `'changes_requested'`, `'rejected'`, `'check_failed'`) and `current_revision_id`; trigger `resources_search` refreshes `public.resource_search_documents` automatically for published items. Returns `loadContributionDetail`.
- **Revisions & Signed Upload Sessions (`CreateRevision`, `CreateUploadSession`, `GetFileForUploadCompletion`, `MarkFileUploadCompleted`, `RemoveDraftFile`, `UPL2`, `UPL3`, `UPL4`, `UPL7`)**:
  - `CreateRevision`: runs inside `WithTx`; locks `public.resources WHERE id = $1 FOR UPDATE` (`404` if missing), checks `uploader_id == p.UploaderID` (`403`) and `status IN ('draft','published','changes_requested','rejected','check_failed','archived')` (`409` if `'processing'`, `'pending_review'`, or `'hidden'`), computes `nextRev = coalesce(max(revision_number), 0) + 1` on `public.resource_revisions`, inserts `public.resource_revisions (resource_id, revision_number, content_kind, link_url, sharing_rights_confirmed_at)` (`now()` when `p.ConfirmSharingRights`), and **only when `status == 'draft'`** updates `public.resources SET current_revision_id = $2 WHERE id = $1`. (For non-draft replacements, `current_revision_id` remains on the existing revision until `SubmitResource` atomically transitions `status = 'processing'` and swaps `current_revision_id` per `resources_state_guard`.)
  - `CreateUploadSession`: runs inside `WithTx`; validates `0 < p.TTL && p.TTL <= 10*time.Minute`, locks `public.resources WHERE id = $1 FOR UPDATE` (`404`), checks `uploader_id == p.UploaderID` (`403`), loads `public.resource_revisions WHERE id = $1 AND resource_id = $2` (`404` if missing), requires `content_kind == "files"` (`422`), `check_status == "pending"` (`409`), and `NOT EXISTS (SELECT 1 FROM public.resource_submissions WHERE revision_id = $1)` (`409`), inserts `public.resource_files` (`storage_state = 'quarantine'`), and inserts `public.upload_sessions (file_id, requested_by, expires_at) VALUES ($1, $2, now() + $3::interval)` using `pgtype.Interval`.
  - `GetFileForUploadCompletion`: runs inside `WithReadTx`; joins `public.resource_files f` -> `public.resource_revisions v` -> `public.resources r` (`WHERE f.id = $1 AND v.id = $2 AND r.id = $3`), returns `404` if missing, `403` if `r.uploader_id != uploaderID`, `409` if already submitted (`EXISTS resource_submissions`), and returns `FileStorageRef`.
  - `MarkFileUploadCompleted`: runs inside `WithTx`; locks `public.resources r` + `public.resource_files f` + latest `public.upload_sessions us` (`ORDER BY us.created_at DESC LIMIT 1 FOR UPDATE`), checks `r.uploader_id == uploaderID` (`403`), unsubmitted revision (`409`), `us.completed_at IS NULL` (`409` `"Upload already completed"` or idempotent return if `f.upload_completed_at != nil && f.byte_size == actualSize`), and `now() <= us.expires_at` (`409 conflict` `"Upload session has expired"`), then updates `us.completed_at = now()` and `f.upload_completed_at = now(), f.byte_size = $actualSize` returning `ResourceFileView`.
  - `RemoveDraftFile`: runs inside `WithTx`; locks `public.resources` (`FOR UPDATE`), checks `uploader_id == uploaderID` (`403`), `v.check_status == "pending"` and unsubmitted (`409`), deletes `public.resource_files WHERE id = $1 AND revision_id = $2 RETURNING ...` (`404` if missing; cascades `upload_sessions`), and returns `FileStorageRef` for quarantine cleanup.
- **Idempotent Submission (`HasOpenCatalogueRequest`, `SubmitResource`, `UPL1`, `UPL6`, `UPL8`, `20261125000800`, `20261125001100`)**:
  - `HasOpenCatalogueRequest`: runs inside `WithReadTx`, returning `SELECT EXISTS (SELECT 1 FROM public.catalogue_requests WHERE resource_id = $1 AND status IN ('pending_moderator', 'pending_admin'))`.
  - `SubmitResource`: runs inside `WithTx`, executing `SELECT app_private.submit_resource($1, $2, $3, $4)` (`actorID`, `resourceID`, `idempotencyKey`, `revisionID`). Serializes per-user quota, replays existing `submission_id` on matching `idempotency_key` retries, enforces `15/day` (`Asia/Karachi`) on first submission only (`first_submitted_at IS NULL`), swaps `current_revision_id` and sets `status = 'processing'`, and inserts `public.file_check_jobs` (firing `file_check_jobs_outbox` -> `public.event_outbox`).
- **Published Resource Viewing & Related Items (`GetResourceDetail`, `ListRelatedResources`, `RES1`, `RES7`, `SEC7`)**:
  - `GetResourceDetail`: runs inside `WithReadTx`; queries `public.resources r` joined to `public.profile_directory pd` (`display_name`, `year_tag`; omits `auth.users.email`), `public.course_offerings o`, `public.courses c`, `public.schools s`, `LEFT JOIN public.terms t`, `LEFT JOIN public.instructors i`, `public.resource_types rt`, `public.resource_revisions rv` (`r.current_revision_id`), with `WHERE r.id = $1 AND r.status <> 'draft' AND (r.status = 'published' OR r.uploader_id = $2 OR $3)`. Computes `helpful_count`, `bookmark_count`, `download_count` (`JOIN resource_files rf JOIN resource_revisions rrv WHERE rrv.resource_id = r.id`), caller flags (`is_bookmarked`, `has_voted_helpful`, `has_reported`, `is_owner`), `Tags`, and `Files` (`resource_files WHERE revision_id = rv.id ORDER BY slot ASC`, stripping internal storage fields via `json:"-"`).
  - `ListRelatedResources`: runs inside `WithReadTx`; finds the `course_id` of `r.id = $1 AND r.status = 'published'`, then queries up to `limit` other `published` resources in that `course_id` (`cand.id <> $1`), ordered by `(SELECT count(*) FROM public.helpful_votes hv WHERE hv.resource_id = cand.id) DESC, cand.published_at DESC, cand.id ASC`, normalizing nil slice to `[]RelatedResource{}`.

## DB Tables & Columns Touched
| Table / View / Function | Columns / Signature | Operations |
|---|---|---|
| `public.resources` | `id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at` | SELECT, INSERT, UPDATE, DELETE (`DeleteDraft`) |
| `public.resource_revisions` | `id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at` | SELECT, INSERT |
| `public.resource_files` | `id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_pages`, `duplicate_of_file_id`, `created_at` | SELECT, INSERT, UPDATE, DELETE |
| `public.resource_tags` / `public.tags` | `resource_id`, `tag_id` / `id`, `name`, `is_active` | SELECT, INSERT, DELETE (`resource_tags`) |
| `public.upload_sessions` | `id`, `file_id`, `requested_by`, `created_at`, `expires_at`, `completed_at` | SELECT, INSERT, UPDATE |
| `public.upload_daily_usage` / `public.platform_settings` | `user_id`, `upload_date`, `submission_count` / `daily_upload_limit`, `upload_timezone` | SELECT, INSERT/UPDATE (via `submit_resource`) |
| `public.resource_submissions` / `public.file_check_jobs` | `id`, `resource_id`, `revision_id`, `idempotency_key` / `id`, `revision_id`, `state`, `last_error` | SELECT, INSERT (via `submit_resource`) |
| `public.catalogue_requests` / `public.resource_duplicate_flags` / `public.audit_log` | Linked draft requests, similarity candidates, latest resource review reason | SELECT |
| `public.profile_directory`, `public.course_offerings`, `public.courses`, `public.schools`, `public.terms`, `public.instructors`, `public.resource_types` | Display & hierarchy metadata (`year_tag`, `code`, `title`, `abbreviation`, `season`, `year`, `name`, `is_active`) | SELECT |
| `public.helpful_votes`, `public.bookmarks`, `public.resource_reports`, `public.resource_downloads` | Aggregates and caller flags in `GetResourceDetail` & `ListRelatedResources` | SELECT |
| `app_private.submit_resource` / `app_private.edit_contribution` | `(uuid, uuid, uuid, uuid) -> uuid` / `(uuid, uuid, text, text, uuid[]) -> void` | SELECT (RPC) |

## Error Handling
- Maps PostgreSQL errors through `db.MapPGError(err)`:
  - `P0002` / `pgx.ErrNoRows` -> `404 not_found`
  - `42501` (`"Verified complete profile required"`, `"Contribution owner required"`) -> `403 forbidden`
  - `23505` (`resource_files_revision_id_slot_key`, `resource_files_storage_provider_storage_container_object_key_key`) -> `409 conflict` (`"File slot already occupied"`)
  - `23503` (invalid `offering_id` / `resource_type_id` / `tag_id`) / `23514` (`resource_tags_limit`, `byte_size` `1..26214400`, `link_url` HTTP(S) check, `resources` title `5..120` check, `upload_sessions` TTL check) -> `422 validation_error`
  - `P0001`:
    - `"Daily upload limit reached"` -> `429 quota_exceeded`
    - `"Idempotency key already used"` -> `409 conflict`
    - `"Resource cannot be submitted by this user in this state"` -> `409 conflict`
    - `"Sharing rights confirmation required"`, `"Complete the upload details before submission"`, `"Complete all file uploads before submission"`, `"Resource type is inactive"`, `"Contribution cannot be edited in its current state"` -> `422 validation_error`
  - `40001` / `40P01` -> `503 service_unavailable` (`Retryable: true`).
- Normalizes all returned slices (`Tags`, `Revisions`, `Files`, `CatalogueRequests`, `DuplicateFlags`, `ContributionSummary`, `RelatedResource`) to non-nil empty slices (`[]T{}`).

## Config / Env Vars
- None directly; receives `*db.Pool` configured via `DATABASE_URL` (`nustverse_backend` role, `DB_STATEMENT_TIMEOUT`) in `services/resource/cmd/server/main.go` and bounded `TTL` values (`<= 10m` from `UPLOAD_URL_TTL`) passed by `UploadService`.

## Test Notes
- Integration tests (`resource_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - `GetUploadQuota` computes `upload_date` using `Asia/Karachi` (`platform_settings.upload_timezone`) and returns `remaining_today = 15` initially.
  - `CreateDraft` allows partial/empty fields; `UpdateDraft` allows partial updates in `draft`, enforces non-null fields in `changes_requested`, rejects > 5 or inactive tags (`422`), and rejects `published` resources (`409`).
  - `DeleteDraft` returns all quarantine `FileStorageRef`s, cascades child records, sets `catalogue_requests.resource_id = NULL`, and rejects submitted resources (`409`).
  - `CreateRevision` sets `current_revision_id` on `draft`, keeps `current_revision_id` on the published revision during replacement until `SubmitResource` swaps it, and blocks link URLs on `"files"` revisions (`422`).
  - `CreateUploadSession` + `MarkFileUploadCompleted` enforce slot uniqueness (`409`), 10-minute TTL expiry (`409`), and unsubmitted revision checks; `RemoveDraftFile` deletes the row and returns `FileStorageRef`.
  - `SubmitResource` creates `resource_submissions`, `file_check_jobs`, and `event_outbox`, returns the exact same `submission_id` on retry with identical `idempotency_key`, blocks a 16th distinct submission on the same day (`429 quota_exceeded`), and allows replacement submissions without consuming quota.
  - `EditContributionMetadata` updates published `title`/`description`/`tags` while preserving `published` status and refreshing `resource_search_documents`.
  - `GetResourceDetail` returns `404` for `draft` (even for owners/admins) and `hidden`/`pending_review` (for other students), strips storage keys (`json:"-"`), omits uploader email, and computes `ListRelatedResources` within the same `course_id`.
