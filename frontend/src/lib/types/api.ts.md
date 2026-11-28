# `frontend/src/lib/types/api.ts`

## Purpose
Legacy/alias TypeScript API type module path (`frontend/src/lib/types/api.ts`) superseded by the canonical wire-contract module **`frontend/src/lib/api/types.ts`** (`MNT1`, `MNT2`). Re-exports all canonical request, query, response, enum, and error-envelope TypeScript definitions so any legacy import path (`@/lib/types/api`) resolves to the exact Go `json:"..."` wire shapes without type drift.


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
