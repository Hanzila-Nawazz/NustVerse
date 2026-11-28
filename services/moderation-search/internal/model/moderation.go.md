# `services/moderation-search/internal/model/moderation.go`

## Purpose
Defines canonical Go domain models, decision/status enumerations, JSON payloads, and pure validation helpers for resource moderation queues, quarantine-safe resource inspection, hidden-resource administration, immutable `public.audit_log` inspection, and read-only compatibility representations of two-stage catalogue requests (`MOD1-7`, `CHK7`, `ADM3`, `ADM4`, `CAT5`, `20261125000400`, `20261125000500`, `20261125001100`).

**Architectural & Contradiction Reconciliation**:
- **Canonical DTO placement & service boundary**:
  - In `services/moderation-search/cmd/server/main.go.md`, `moderation_repo.go.md`, `moderation_service.go.md`, and `handler/moderation.go.md`, these structs live directly inside `repository` (`moderation_repo.go`, `audit.go`) and `service` (`moderation_service.go`), while `catalogue_requests` CRUD/review belongs to `services/identity-catalogue` (`catalogue_repo.go` / `handler/catalogue.go`) and global `/api/v1/admin/audit-logs` querying belongs to `services/identity-catalogue/internal/handler/admin.go`.
  - When `services/moderation-search/internal/model/moderation.go` is retained as a shared `package model` file (imported by handlers/services/repos or type-aliased from `repository`/`service`), its structs and enums **must** match the exact PostgreSQL migrations and canonical API contracts below rather than the earlier thin stub.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Removes non-existent `ModerationReview` (`"approve" | "request_changes" | "reject"`)**: There is no `moderation_reviews` table. Pending queue timing comes from `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at` = `pending_since + 72h`), legal decisions in `app_private.review_resource` (`20261125000400`) are **`"published" | "changes_requested" | "rejected" | "hidden" | "archived"`**, and every decision is recorded in `public.audit_log`.
  2. **Fixes `AuditEntry` / `AuditLogEntry` SQL columns (`20261125000400`)**: Replaces non-existent `TargetType` / `TargetID` with exact `public.audit_log` columns **`EntityType` (`entity_type`)** and **`EntityID` (`entity_id`)**, adds **`ActorName`** (`LEFT JOIN public.profiles`, preserving system actions where `actor_id IS NULL`) and **`Details json.RawMessage`** (`details jsonb NOT NULL DEFAULT '{}'`), and adds `AuditLogFilter`.
  3. **Fixes `CatalogueRequest` schema & status enum (`20261125000400`, `20261125001100`)**: Replaces `DraftID`, `RequestType`, `RequestedText`, and `"declined"` with exact `public.catalogue_requests` fields: `ResourceID` (`resource_id`), `ProgrammeID` (`programme_id`), `Kind` (`"course" | "instructor" | "term" | "resource_type"`), `ProposedName` (`proposed_name`), `ProposedCode` (`proposed_code`), `Details` (`details`), `Status` (`"pending_moderator" | "pending_admin" | "approved" | "rejected"` — **NOT** `"declined"`), `ResolvedCourseID`, `ResolvedInstructorID`, `ResolvedTermID`, `ResolvedResourceTypeID`, `ReviewedBy`, `ReviewedAt`, and `ReviewReason`.
  4. **Enforces quarantine-safe inspection (`CHK7`)**: `ModerationFileDetail` marks internal storage locators (`StorageProvider`, `StorageContainer`, `ObjectKey`) with `json:"-"` so presigned quarantine download URLs or internal object paths are never serialized to clients.
  5. **Adds JSON struct tags & complete queue/detail models**: Adds `ModerationQueueItem`, `ModerationQueueFilter`, `ModerationDuplicateFlag`, `ModerationReportItem`, `ModerationAuditItem`, `ModerationResourceDetail`, `HiddenResourceSummary`, `ReviewResourceInput`, and `StorageObjectRef` aligned with `frontend/src/lib/api/types.ts`.

## Imports
- `encoding/json`
- `strings`
- `time`
- `github.com/google/uuid`

## Exports
```go
package model

type ModerationDecision string

const (
	DecisionPublished        ModerationDecision = "published"
	DecisionChangesRequested ModerationDecision = "changes_requested"
	DecisionRejected         ModerationDecision = "rejected"
	DecisionHidden           ModerationDecision = "hidden"
	DecisionArchived         ModerationDecision = "archived"
)

type CatalogueRequestKind string

const (
	CatalogueKindCourse       CatalogueRequestKind = "course"
	CatalogueKindInstructor   CatalogueRequestKind = "instructor"
	CatalogueKindTerm         CatalogueRequestKind = "term"
	CatalogueKindResourceType CatalogueRequestKind = "resource_type"
)

type CatalogueRequestStatus string

const (
	CatalogueStatusPendingModerator CatalogueRequestStatus = "pending_moderator"
	CatalogueStatusPendingAdmin     CatalogueRequestStatus = "pending_admin"
	CatalogueStatusApproved         CatalogueRequestStatus = "approved"
	CatalogueStatusRejected         CatalogueRequestStatus = "rejected"
)

type ReviewResourceInput struct {
	Decision ModerationDecision `json:"decision"`
	Reason   *string            `json:"reason,omitempty"`
}

type ModerationQueueFilter struct {
	CourseID *uuid.UUID
	SchoolID *uuid.UUID
	Limit    int
	Offset   int
}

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

type AuditLogEntry struct {
	ID         uuid.UUID       `json:"id"`
	ActorID    *uuid.UUID      `json:"actor_id,omitempty"`
	ActorName  *string         `json:"actor_name,omitempty"`
	EntityType string          `json:"entity_type"`
	EntityID   uuid.UUID       `json:"entity_id"`
	Action     string          `json:"action"`
	Reason     *string         `json:"reason,omitempty"`
	Details    json.RawMessage `json:"details"`
	CreatedAt  time.Time       `json:"created_at"`
}

type AuditLogFilter struct {
	ActorID    *uuid.UUID
	EntityType *string
	EntityID   *uuid.UUID
	Action     *string
	Limit      int
	Offset     int
}

// Compatibility type matching public.catalogue_requests (canonically owned by services/identity-catalogue/internal/repository/catalogue_repo.go).
type CatalogueRequest struct {
	ID                     uuid.UUID              `json:"id"`
	ResourceID             *uuid.UUID             `json:"resource_id,omitempty"`
	RequesterID            uuid.UUID              `json:"requester_id"`
	RequesterName          string                 `json:"requester_name,omitempty"`
	ProgrammeID            uuid.UUID              `json:"programme_id"`
	ProgrammeName          string                 `json:"programme_name,omitempty"`
	Kind                   CatalogueRequestKind   `json:"kind"`
	ProposedName           string                 `json:"proposed_name"`
	ProposedCode           *string                `json:"proposed_code,omitempty"`
	Details                *string                `json:"details,omitempty"`
	Status                 CatalogueRequestStatus `json:"status"`
	ResolvedCourseID       *uuid.UUID             `json:"resolved_course_id,omitempty"`
	ResolvedInstructorID   *uuid.UUID             `json:"resolved_instructor_id,omitempty"`
	ResolvedTermID         *uuid.UUID             `json:"resolved_term_id,omitempty"`
	ResolvedResourceTypeID *uuid.UUID             `json:"resolved_resource_type_id,omitempty"`
	ReviewedBy             *uuid.UUID             `json:"reviewed_by,omitempty"`
	ReviewedAt             *time.Time             `json:"reviewed_at,omitempty"`
	ReviewReason           *string                `json:"review_reason,omitempty"`
	CreatedAt              time.Time              `json:"created_at"`
}

func IsValidModerationDecision(d string) (ModerationDecision, bool)
func DecisionRequiresReason(d ModerationDecision) bool
```

## Connections to Other Files
- Aligns 1:1 with DTOs in `services/moderation-search/internal/repository/moderation_repo.go`, `services/moderation-search/internal/repository/audit.go`, and `services/moderation-search/internal/service/moderation_service.go`.
- Consumed by `services/moderation-search/internal/handler/moderation.go` and `services/moderation-search/internal/handler/audit.go` (when `package model` is referenced or type-aliased).
- Mirrors JSON contracts in `frontend/src/lib/api/types.ts` (`ModerationQueueItem`, `ModerationResourceDetail`, `HiddenResourceSummary`, `ReviewResourceInput`, `AuditLogEntry`, `CatalogueRequest`).
- `CatalogueRequest` mirrors `services/identity-catalogue/internal/repository/catalogue_repo.go`.
- `AuditLogEntry` and `AuditLogFilter` mirror `services/identity-catalogue/internal/repository/admin_repo.go`.

## Endpoints / Logic Owned
*(Pure model/value-object package — owns no HTTP routes or SQL queries directly.)*
- **`IsValidModerationDecision(d string)`**:
  - Normalizes `strings.ToLower(strings.TrimSpace(d))` and checks membership in `{"published", "changes_requested", "rejected", "hidden", "archived"}`.
- **`DecisionRequiresReason(d ModerationDecision)`**:
  - Returns `true` for `DecisionChangesRequested` and `DecisionRejected` (`MOD3`, matching `app_private.review_resource`).
- **JSON Serialization Guarantees**:
  - `ModerationFileDetail` omits `StorageProvider`, `StorageContainer`, and `ObjectKey` (`json:"-"`) so quarantine storage paths never leak over HTTP (`CHK7`, `SEC5`).
  - `AuditLogEntry.Details` and `ModerationAuditItem.Details` serialize raw `jsonb` metadata (`{"previous_status": "..."}`) without double-encoding.

## DB Tables & Columns Touched
None directly (pure Go structs). Maps 1:1 to columns defined in `supabase/migrations/20261125000400_create_moderation.sql`, `20261125000500_create_student_interactions.sql`, and `20261125001100_link_draft_catalogue_requests.sql`:
- `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `pending_since`, `published_at`, `updated_at`)
- `public.resource_revisions` (`id`, `resource_id`, `revision_number`, `content_kind`, `link_url`)
- `public.resource_files` (`id`, `revision_id`, `slot`, `original_name`, `byte_size`, `storage_provider`, `storage_container`, `object_key`, `storage_state`, `detected_format`, `sha256`, `antivirus_result`, `check_status`, `extracted_text`, `extracted_pages`, `duplicate_of_file_id`)
- `public.resource_duplicate_flags` (`resource_id`, `candidate_resource_id`, `similarity`, `created_at`)
- `public.resource_reports` (`user_id`, `resource_id`, `reason`, `created_at`)
- `public.audit_log` (`id`, `actor_id`, `entity_type`, `entity_id`, `action`, `reason`, `details`, `created_at`)
- `public.catalogue_requests` (`id`, `resource_id`, `requester_id`, `programme_id`, `kind`, `proposed_name`, `proposed_code`, `details`, `status`, `resolved_course_id`, `resolved_instructor_id`, `resolved_term_id`, `resolved_resource_type_id`, `reviewed_by`, `reviewed_at`, `review_reason`, `created_at`)

## Error Handling
- Pure helper `IsValidModerationDecision` returns `(ModerationDecision, false)` on unknown strings (`"approve"`, `"reject"`, `"deleted"`), allowing `ModerationService` to return `422 validation_error` before touching PostgreSQL.
- `json.RawMessage` fields default cleanly to `{}` during repository scanning so `json.Marshal` never fails on empty `details`.

## Config / Env Vars
- None (pure domain types).

## Test Notes
- Unit tests (`moderation_test.go`):
  - `IsValidModerationDecision` accepts `"published"`, `"changes_requested"`, `"rejected"`, `"hidden"`, `"archived"` (case/whitespace normalized) and rejects legacy `"approve"`, `"request_changes"`, `"reject"`.
  - `DecisionRequiresReason` returns `true` for `DecisionChangesRequested` and `DecisionRejected`, and `false` for `DecisionPublished`.
  - `json.Marshal(ModerationFileDetail{ObjectKey: "resources/...", StorageContainer: "nustverse-quarantine", ...})` excludes `object_key`, `storage_container`, and `storage_provider` from serialized JSON (`CHK7`).
  - `AuditLogEntry` and `CatalogueRequest` round-trip JSON keys matching `frontend/src/lib/api/types.ts` (`entity_type`, `entity_id`, `resource_id`, `review_reason`, `status: "rejected"`).
