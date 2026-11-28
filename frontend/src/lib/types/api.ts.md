# `frontend/src/lib/types/api.ts`

## Purpose
Legacy/alias TypeScript API type module path (`frontend/src/lib/types/api.ts`) superseded by the canonical wire-contract module **`frontend/src/lib/api/types.ts`** (`MNT1`, `MNT2`). Re-exports all canonical request, query, response, enum, and error-envelope TypeScript definitions so any legacy import path (`@/lib/types/api`) resolves to the exact Go `json:"..."` wire shapes without type drift.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `frontend/src/lib/api/types.ts` (`blueprint/CHECKLIST.md`, `frontend/src/lib/api/client.ts.md`)**:
  - `frontend/src/lib/api/types.ts` is the canonical single source of truth imported by `frontend/src/lib/api/client.ts`, `identity.ts`, `resource.ts`, `search.ts`, `moderation.ts`, hooks, components, and App Router pages.
  - **Recommended structure**: `frontend/src/lib/types/api.ts` should either be removed once all imports use `@/lib/api/types` or consist solely of `export * from "@/lib/api/types";` — never redefine separate, incompatible interfaces.
- **Fixes 7 contradictions from the earlier thin stub**:
  1. **Canonical response & error envelopes (`services/pkg/httputil/response.go.md`, `client.ts.md`)**: Replaces `ApiResponse<T>` (`{ data: T }`) and `PaginatedResponse<T>` (`{ data: T[]; meta: { page, per_page, total } }`) with `ListResponse<T>` (`{ items: T[]; pagination: PageMeta }` where `PageMeta` is `{ page, per_page, total?, has_more }`), `ItemsResponse<T>` (`{ items: T[] }`), and `ErrorResponse` (`{ error: ErrorBody }` where `ErrorBody` includes `request_id?` and `details?`). Single-object endpoints return the DTO directly, not wrapped in `{ data }`.
  2. **Canonical profile DTOs (`profile_repo.go.md`)**: Replaces `Profile` (`user_id`, `upload_count`) with `MyProfile` (`id`, `email`, `email_verified`, `has_profile`, `is_profile_complete`, `campus_*`, `school_*`, `programme_*`, `admission_year?`, `year_tag?`, `section?`, `residence?`, `show_section`, `show_residence`, `batch_self_changes`, `is_suspended`, `roles`, `moderator_scopes?`) and `PublicProfile` (`published_resource_count`, `helpful_vote_total`), plus `SupportRequest`.
  3. **Exact academic catalogue & SQL parity (`20261125000100`, `catalogue_repo.go.md`)**: Moves `aliases` off `Course` onto `CourseDetail extends Course { aliases: CourseAlias[]; programmes: Programme[] }`; renames `ResourceType.active` -> `ResourceType.is_active`; includes `"Winter"` in `TermSeason`; aligns `CourseOffering` nullable `term_*` and `instructor_*` fields for `"Not sure"` offerings; adds `Tag` and `AllowedDomainsResponse`.
  4. **Lowercase `ResourceStatus` & `ResourceDetail` / `ContributionDetail` split (`20261125000300`, `resource_repo.go.md`)**: Replaces `Resource` (`state`, `type`, `offering`, `tags: string[]`) and `FileRecord` (`filename`, `mime_type`) with `ResourceStatus` (`"draft" | "processing" | "pending_review" | "published" | "changes_requested" | "rejected" | "hidden" | "archived" | "check_failed"`), `ContributionSummary`, `ContributionDetail`, `ResourceDetail`, `RelatedResource`, `ResourceRevisionView`, and `ResourceFileView` (`original_name`, `byte_size`, `detected_format?`, `storage_state`, `antivirus_result`, `check_status`, `extracted_pages`).
  5. **Canonical search types (`search_repo.go.md`)**: Replaces `SearchResult` (`resource_id`, `course_name`) and `Suggestion` (`{ text }`) with `SearchResultItem` (`id`, `course_code`, `course_title`, `file_formats`, `file_count`, `total_bytes`, `tags`, `score`, `published_at`) and `SearchSuggestion` (`{ kind: "course" | "instructor"; id: string; label: string }`).
  6. **Canonical moderation, catalogue-request & audit types (`moderation_repo.go.md`, `20261125000400`, `20261125001100`)**: Replaces `QueueItem` (`escalate_at`) with `ModerationQueueItem` (`pending_since`, `escalation_at`, `is_escalated`, `is_own_upload`) and `ModerationResourceDetail`; updates `CatalogueRequest` to `kind: "course" | "instructor" | "term" | "resource_type"`, `proposed_name`, `proposed_code?`, `status`, `resolved_*_id`, `reviewed_by`, `reviewed_at`, `review_reason`; updates `AuditEntry` to `AuditLogEntry` (`entity_type`, `entity_id`, `actor_id?`, `actor_name?`, `action`, `reason?`, `details`, `created_at`).
  7. **Adds missing Notifications, Interactions & Admin contracts (`types.ts.md`)**: Includes `UploadQuotaStatus`, `UploadSessionResponse`, `DownloadURLResponse`, `HelpfulVoteResult`, `ReportResult`, `NotificationItem`, `NotificationPreferences`, `CourseFollowItem`, `AdminUserSummary`, `AdminStats`, and upload constants (`ALLOWED_FILE_EXTENSIONS`, `MAX_UPLOAD_FILES`, `MAX_FILE_SIZE_BYTES`).

## Imports
- Re-exports directly from `@/lib/api/types` (`frontend/src/lib/api/types.ts`):
  ```ts
  export * from "@/lib/api/types";
  ```

## Exports
Canonical barrel re-export (`export * from "@/lib/api/types"`), exposing the full surface defined in `frontend/src/lib/api/types.ts`:
```ts
// Envelopes & Pagination
export type {
  ErrorBody,
  ErrorResponse,
  PageMeta,
  ListResponse,
  ItemsResponse,
  PaginationQuery,
} from "@/lib/api/types";

// Auth, Profile & Support
export type {
  RoleCode,
  AllowedDomainsResponse,
  ResidenceType,
  SupportRequestCategory,
  SupportRequestStatus,
  ModeratorScope,
  MyProfile,
  PublicProfile,
  UpsertProfileInput,
  SupportRequest,
  CreateSupportRequestInput,
} from "@/lib/api/types";

// Academic Catalogue & Two-Stage Requests
export type {
  TermSeason,
  CatalogueRequestKind,
  CatalogueRequestStatus,
  CatalogueReviewDecision,
  Campus,
  School,
  Programme,
  CourseAlias,
  Course,
  CourseDetail,
  Instructor,
  Term,
  ResourceType,
  CourseOffering,
  Tag,
  CatalogueRequest,
  CourseQueryParams,
  InstructorQueryParams,
  OfferingQueryParams,
  CatalogueRequestQueueQuery,
  CreateCatalogueRequestInput,
  ReviewCatalogueRequestInput,
} from "@/lib/api/types";

// Resources, Uploads, Downloads & Interactions
export type {
  ResourceStatus,
  ContentKind,
  FileFormat,
  CheckStatus,
  StorageState,
  AntivirusResult,
  TagRef,
  ResourceFileView,
  ResourceRevisionView,
  LinkedCatalogueRequest,
  DuplicateFlagView,
  ContributionSummary,
  ContributionDetail,
  ResourceDetail,
  RelatedResource,
  UploadQuotaStatus,
  CreateDraftInput,
  UpdateDraftInput,
  EditMetadataInput,
  CreateRevisionInput,
  CreateUploadSessionInput,
  PresignedPut,
  UploadSessionResponse,
  SubmitInput,
  SubmitResult,
  DownloadDisposition,
  DownloadURLInput,
  DownloadURLResponse,
  BookmarkStatusResponse,
  BookmarkItem,
  HelpfulVoteResult,
  ReportCategory,
  CreateReportInput,
  ReportResult,
} from "@/lib/api/types";

// Search, Moderation, Notifications & Admin
export type {
  SearchSort,
  SearchQueryParams,
  SearchResultItem,
  SearchSuggestion,
  NoResultQuerySummary,
  ModerationDecision,
  ModerationQueueQuery,
  ModerationQueueItem,
  ModerationFileDetail,
  ModerationDuplicateFlag,
  ModerationReportItem,
  ModerationAuditItem,
  ModerationResourceDetail,
  HiddenResourceSummary,
  ReviewResourceInput,
  NotificationItem,
  UnreadCountResponse,
  MarkAllReadResponse,
  NotificationPreferences,
  UpdatePreferencesInput,
  CourseFollowItem,
  AllowedEmailDomain,
  AdminUserSummary,
  AdminUserQuery,
  ModeratorScopeInput,
  SupportRequestAdminView,
  AdminSupportRequestQuery,
  AuditLogEntry,
  AuditLogQuery,
  NoResultSearchStat,
  AdminStats,
  ReasonRequest,
  MergeOfferingsInput,
  MergeOfferingsResponse,
  GrantRoleRequest,
  ReplaceModeratorScopesRequest,
  ReviewSupportRequestInput,
} from "@/lib/api/types";

// Shared Upload Validation Constants
export {
  ALLOWED_FILE_EXTENSIONS,
  MAX_UPLOAD_FILES,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/api/types";
```

## Connections to Other Files
- **Canonical source delegated to**: `frontend/src/lib/api/types.ts`.
- **Consumed by** (for any legacy `@/lib/types/api` imports; new code imports `@/lib/api/types`):
  - `frontend/src/lib/api/client.ts`
  - `frontend/src/lib/api/identity.ts`, `resource.ts`, `search.ts`, `moderation.ts`
  - `frontend/src/hooks/useAuth.ts`, `useResource.ts`, `useSearch.ts`
  - `frontend/src/components/` and `frontend/src/app/` pages.
- **Wire parity with Go backend**:
  - `services/pkg/httputil/response.go` (`ErrorResponse`, `ListResponse[T]`, `PageMeta`)
  - `services/identity-catalogue/internal/repository/{profile_repo,catalogue_repo,admin_repo}.go`
  - `services/resource/internal/repository/{resource_repo,interaction_repo}.go`
  - `services/moderation-search/internal/repository/{moderation_repo,search_repo,notification_repo}.go`

## Endpoints / Logic Owned
- Pure compile-time TypeScript re-export barrel; owns no runtime network calls or state.
- Enforces exact snake_case wire field parity and discriminated union constraints (`ResourceStatus`, `RoleCode`, `TermSeason`, `CatalogueRequestKind`, `ReportCategory`, `ModerationDecision`, `SearchSort`) matching PostgreSQL `CHECK` constraints across the UI.

## DB Tables & Columns Touched
- None directly; mirrors Go JSON projections derived from `public.*` tables and views (`public.profile_directory`, `public.moderation_queue`, `public.resources`, `public.resource_files`, `public.catalogue_requests`, `public.support_requests`, `public.audit_log`, etc.).

## Error Handling
- `ErrorResponse` and `ErrorBody` match `httputil.ErrorResponse` (`code`, `message`, `request_id?`, `details?`).
- Runtime `ApiError` class (which wraps `ErrorBody` + HTTP status + `retryAfterSeconds`) lives in `frontend/src/lib/api/client.ts` rather than in this pure type barrel so `types` files stay zero-runtime-dependency.

## Config / Env Vars
- None.

## Test Notes
- Verified by `cd frontend && npm run typecheck` (`tsc --noEmit` with `strict: true`).
- Confirm zero duplicate/shadow interface declarations exist in `frontend/src/lib/types/api.ts` relative to `frontend/src/lib/api/types.ts`, and verify imports from both `@/lib/api/types` and `@/lib/types/api` resolve identically.
