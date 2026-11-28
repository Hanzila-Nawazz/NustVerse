# `services/resource/internal/model/resource.go`

## Purpose
Core domain enums, entity models, request/input DTOs, and pre-SQL validation helpers for resources, revisions, attached file metadata, upload sessions, tags, duplicate flags, and submissions (`UPL1-8`, `CHK1-7`, `RES1`, `MOD4`, `20261125000300`, `20261125000800`, `20261125001000`).

**Architectural & Contradiction Reconciliation**:
- **Aligns with `resource_repo.go.md`, `upload_service.go`, `draft.go.md`, `upload.go.md`, and `frontend/src/lib/api/types.ts.md`**:
  - In the consolidated `blueprint/CHECKLIST.md` layout, projection DTOs (`ContributionSummary`, `ContributionDetail`, `ResourceDetail`, `ResourceRevisionView`, `ResourceFileView`, `UploadQuotaStatus`) live in `services/resource/internal/repository/resource_repo.go`, and service input/output structs (`CreateDraftInput`, `UpdateDraftInput`, `EditMetadataInput`, `CreateRevisionInput`, `CreateUploadSessionInput`, `SubmitInput`, `SubmitResult`) live in `services/resource/internal/service/upload_service.go`. If `services/resource/internal/model/resource.go` is retained as the shared domain model package (`package model`), its enums, field names, JSON tags, and validation rules **must** match the PostgreSQL schema and repository/service contracts below without drifting.
- **Fixes 7 contradictions from the earlier thin stub**:
  1. **Canonical lowercase `ResourceStatus` constants (`20261125000300`)**: Earlier stub used Title-Case strings (`"Draft"`, `"Pending Review"`, `"Check failed"`). PostgreSQL `resources.status` `CHECK` constraint and frontend `ResourceStatus` require exact lowercase snake_case values: `"draft"`, `"processing"`, `"pending_review"`, `"published"`, `"changes_requested"`, `"rejected"`, `"hidden"`, `"archived"`, `"check_failed"`.
  2. **Exact `Resource` columns & nullable draft fields (`20261125000300`, `UPL6`)**: `OfferingID`, `ResourceTypeID`, and `Title` are pointer/nullable fields (`*uuid.UUID`, `*string`) because `status = 'draft'` permits saving incomplete fields before resolving missing catalogue requests; adds `CurrentRevisionID`, `FirstSubmittedAt`, `PendingSince`, `PublishedAt`.
  3. **Exact `Revision` columns (`public.resource_revisions`)**: Adds `RevisionNumber int32`, `ContentKind string` (`"files" | "link"`), `SharingRightsConfirmedAt *time.Time`, `CheckStatus string` (`"pending" | "running" | "passed" | "failed"`), and removes non-existent `CheckedAt`.
  4. **Exact `FileRecord` columns (`public.resource_files` — NO `mime_type`, NO `filename`)**: Replaces `Filename`, `MIMEType`, `SizeBytes`, `StorageBucket`, `StorageKey`, `SHA256Hash` with exact SQL columns `Slot` (`int16` 1..5), `OriginalName`, `ByteSize` (`int64` 1..26214400), `StorageProvider`, `StorageContainer`, `ObjectKey`, `StorageState` (`"quarantine" | "clean" | "deleted"`), `UploadCompletedAt`, `DetectedFormat`, `SHA256`, `AntivirusResult`, `CheckStatus`, `ExtractedPages` (`0..50`), `DuplicateOfFileID`, `CreatedAt`.
  5. **Partial `CreateDraftInput` & `EditMetadataInput` with `tag_ids []uuid.UUID` (`20261125001000`, `draft.go.md`)**: Replaces required `CreateDraftRequest` and string-tagged `EditContributionRequest` with nullable `CreateDraftInput` and `EditMetadataInput{Title string, Description *string, TagIDs []uuid.UUID}` matching `app_private.edit_contribution(..., new_tags uuid[])`.
  6. **Unified `SubmitInput` & `CreateRevisionInput` (`20261125000800`, `upload.go.md`)**: Replaces `SubmitRequest{RequestKey, LinkURL}` with `CreateRevisionInput{ContentKind, LinkURL, ConfirmSharingRights}` (where `LinkURL` is validated `http(s)://...`) and `SubmitInput{IdempotencyKey uuid.UUID, RevisionID *uuid.UUID}`.
  7. **Single-slot `CreateUploadSessionInput` (`upload.go.md`, `UPL2`)**: Replaces `UploadURLRequest{Filename, MIMEType}` with `CreateUploadSessionInput{Slot int16, OriginalName string, ByteSize int64, ContentType string}`.

## Imports
- `regexp`
- `strings`
- `time`
- `github.com/google/uuid`

## Exports
```go
package model

type ResourceStatus string

const (
	StatusDraft            ResourceStatus = "draft"
	StatusProcessing       ResourceStatus = "processing"
	StatusPendingReview    ResourceStatus = "pending_review"
	StatusPublished        ResourceStatus = "published"
	StatusChangesRequested ResourceStatus = "changes_requested"
	StatusRejected         ResourceStatus = "rejected"
	StatusHidden           ResourceStatus = "hidden"
	StatusArchived         ResourceStatus = "archived"
	StatusCheckFailed      ResourceStatus = "check_failed"
)

type ContentKind string

const (
	ContentKindFiles ContentKind = "files"
	ContentKindLink  ContentKind = "link"
)

type CheckStatus string

const (
	CheckPending CheckStatus = "pending"
	CheckRunning CheckStatus = "running"
	CheckPassed  CheckStatus = "passed"
	CheckFailed  CheckStatus = "failed"
)

type StorageState string

const (
	StorageQuarantine StorageState = "quarantine"
	StorageClean      StorageState = "clean"
	StorageDeleted    StorageState = "deleted"
)

type AntivirusResult string

const (
	AVPending  AntivirusResult = "pending"
	AVClean    AntivirusResult = "clean"
	AVInfected AntivirusResult = "infected"
	AVError    AntivirusResult = "error"
)

const (
	MaxUploadFiles    = 5
	MaxFileSizeBytes  = int64(26_214_400) // 25 MiB (resource_files.byte_size CHECK)
	MaxResourceTags   = 5
	MinTitleRunes     = 5
	MaxTitleRunes     = 120
	MaxDescRunes      = 2000
)

type Resource struct {
	ID                uuid.UUID      `json:"id"`
	UploaderID        uuid.UUID      `json:"uploader_id"`
	OfferingID        *uuid.UUID     `json:"offering_id,omitempty"`
	ResourceTypeID    *uuid.UUID     `json:"resource_type_id,omitempty"`
	Title             *string        `json:"title,omitempty"`
	Description       *string        `json:"description,omitempty"`
	Status            ResourceStatus `json:"status"`
	CurrentRevisionID *uuid.UUID     `json:"current_revision_id,omitempty"`
	FirstSubmittedAt  *time.Time     `json:"first_submitted_at,omitempty"`
	PendingSince      *time.Time     `json:"pending_since,omitempty"`
	PublishedAt       *time.Time     `json:"published_at,omitempty"`
	CreatedAt         time.Time      `json:"created_at"`
	UpdatedAt         time.Time      `json:"updated_at"`
}

type Revision struct {
	ID                       uuid.UUID    `json:"id"`
	ResourceID               uuid.UUID    `json:"resource_id"`
	RevisionNumber           int32        `json:"revision_number"`
	ContentKind              ContentKind  `json:"content_kind"`
	LinkURL                  *string      `json:"link_url,omitempty"`
	SharingRightsConfirmedAt *time.Time   `json:"sharing_rights_confirmed_at,omitempty"`
	CheckStatus              CheckStatus  `json:"check_status"`
	Files                    []FileRecord `json:"files,omitempty"`
	CreatedAt                time.Time    `json:"created_at"`
}

type FileRecord struct {
	ID                uuid.UUID       `json:"id"`
	RevisionID        uuid.UUID       `json:"revision_id"`
	Slot              int16           `json:"slot"` // 1..5
	OriginalName      string          `json:"original_name"`
	ByteSize          int64           `json:"byte_size"` // 1..26214400
	StorageProvider   string          `json:"-"`
	StorageContainer  string          `json:"-"`
	ObjectKey         string          `json:"-"`
	StorageState      StorageState    `json:"storage_state"`
	UploadCompletedAt *time.Time      `json:"upload_completed_at,omitempty"`
	DetectedFormat    *string         `json:"detected_format,omitempty"` // pdf|docx|pptx|xlsx|jpg|png|zip
	SHA256            *string         `json:"sha256,omitempty"`
	AntivirusResult   AntivirusResult `json:"antivirus_result"`
	CheckStatus       CheckStatus     `json:"check_status"`
	ExtractedPages    int16           `json:"extracted_pages"` // 0..50
	DuplicateOfFileID *uuid.UUID      `json:"duplicate_of_file_id,omitempty"`
	CreatedAt         time.Time       `json:"created_at"`
}

type CreateDraftInput struct {
	OfferingID     *uuid.UUID  `json:"offering_id,omitempty"`
	ResourceTypeID *uuid.UUID  `json:"resource_type_id,omitempty"`
	Title          *string     `json:"title,omitempty"`
	Description    *string     `json:"description,omitempty"`
	TagIDs         []uuid.UUID `json:"tag_ids,omitempty"`
}

type UpdateDraftInput = CreateDraftInput

type EditMetadataInput struct {
	Title       string      `json:"title"`
	Description *string     `json:"description,omitempty"`
	TagIDs      []uuid.UUID `json:"tag_ids"`
}

type CreateRevisionInput struct {
	ContentKind          ContentKind `json:"content_kind"`
	LinkURL              *string     `json:"link_url,omitempty"`
	ConfirmSharingRights bool        `json:"confirm_sharing_rights"`
}

type CreateUploadSessionInput struct {
	Slot         int16  `json:"slot"`
	OriginalName string `json:"original_name"`
	ByteSize     int64  `json:"byte_size"`
	ContentType  string `json:"content_type,omitempty"`
}

type SubmitInput struct {
	IdempotencyKey uuid.UUID  `json:"idempotency_key"`
	RevisionID     *uuid.UUID `json:"revision_id,omitempty"`
}

func ValidResourceStatus(status string) bool
func ValidContentKind(kind string) bool
func ValidAllowedExtension(filename string) (string, bool)
func ValidLinkURL(raw string) bool
```

## Connections to Other Files
- Reconciled counterpart for projection DTOs in `services/resource/internal/repository/resource_repo.go` (`ContributionDetail`, `ResourceDetail`, `ResourceRevisionView`, `ResourceFileView`) and input structs in `services/resource/internal/service/upload_service.go`.
- Used by `services/resource/internal/repository/resource.go`, `services/resource/internal/service/resource.go`, `services/resource/internal/handler/draft.go`, and `services/resource/internal/handler/upload.go`.
- Wire JSON tags match `frontend/src/lib/api/types.ts` (and `frontend/src/lib/types/api.ts`).
- Mirrors PostgreSQL definitions in `supabase/migrations/20261125000300_create_resource_uploads.sql`, `20261125000800_complete_workflow_helpers.sql`, and `20261125001000_add_contribution_edits.sql`.

## Endpoints / Logic Owned
*(Pure domain model and validation helpers — exposes no HTTP routes directly.)*
- **`ValidResourceStatus` / `ValidContentKind`**:
  - Validates incoming `?status=` filters and `content_kind` values against exact SQL `CHECK` sets (`draft`..`check_failed`; `files` | `link`) before DB execution.
- **`ValidAllowedExtension`**:
  - Extracts lowercase extension and accepts `.pdf`, `.docx`, `.pptx`, `.xlsx`, `.jpg`, `.jpeg`, `.png`, `.zip` (`UPL2`), mapping `.jpeg` -> `jpg` for format hints (real magic-byte verification still runs asynchronously in `worker-file-check`).
- **`ValidLinkURL`**:
  - Matches `^https?://[^/\s]+\S*$` (`20261125000300` `CHECK` constraint, `UPL3`), enforcing `http` or `https` and rejecting `javascript:`, `file:`, or whitespace-containing URLs.
- **Database State & Exclusivity Invariants**:
  - Mutual exclusivity between `files` and `link` is enforced by `public.resource_revisions` `CHECK` constraint AND `app_private.validate_file_revision()` trigger.
  - All state transitions are enforced by `app_private.resource_state_guard()` trigger and `app_private.submit_resource`, `app_private.review_resource`, and `app_private.hide_after_reports`.

## DB Tables & Columns Touched
Maps 1-to-1 to the following tables and exact columns (read/written by repositories, not directly in `model`):
- `public.resources`: `id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `first_submitted_at`, `pending_since`, `published_at`, `created_at`, `updated_at`
- `public.resource_revisions`: `id`, `resource_id`, `revision_number`, `content_kind`, `link_url`, `sharing_rights_confirmed_at`, `check_status`, `created_at`
- `public.resource_files`: `id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `upload_completed_at`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`, `created_at`
- `public.resource_tags` (`resource_id`, `tag_id`) and `public.tags` (`id`, `name`, `is_active`)
- `public.upload_sessions` (`id`, `file_id`, `requested_by`, `created_at`, `expires_at`, `completed_at`)
- `public.resource_submissions` (`id`, `resource_id`, `revision_id`, `submitted_by`, `idempotency_key`, `created_at`).

## Error Handling
- Pure structs and deterministic boolean validators return no I/O errors; service/handler callers map failed checks into `*db.AppError` (`422 validation_error`).
- Internal storage fields (`StorageProvider`, `StorageContainer`, `ObjectKey`) carry `json:"-"` tags so private bucket keys are never serialized to clients (`SEC5`).

## Config / Env Vars
- None.

## Test Notes
- Unit tests (`resource_model_test.go`):
  - `ValidResourceStatus` accepts all 9 SQL states (`"draft"`, `"pending_review"`, `"check_failed"`, etc.) and rejects Title-Case `"Pending Review"` or `"Draft"`.
  - `ValidAllowedExtension` accepts `.pdf`, `.JPEG`, `.zip` and rejects `.exe`, `.svg`, `.html`.
  - `ValidLinkURL` accepts `https://drive.google.com/file/d/123` and `http://example.edu.pk/notes.pdf`, and rejects `ftp://...`, `javascript:alert(1)`, and URLs containing spaces.
  - JSON marshaling of `FileRecord` omits `StorageProvider`, `StorageContainer`, and `ObjectKey` (`json:"-"`).
