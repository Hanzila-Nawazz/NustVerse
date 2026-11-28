# `frontend/src/lib/api/types.ts`

## Purpose
Canonical TypeScript contract definitions for every NustVerse HTTP request payload, query parameter object, response DTO, domain enum, and standardized error envelope shared across `frontend/src/lib/api/client.ts`, UI components, and App Router pages (`MNT1`, `MNT2`). Mirrors Go JSON struct tags (`json:"..."`) across `services/pkg/httputil`, `services/pkg/storage`, and all three Go HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`), as well as PostgreSQL `CHECK` constraints in `supabase/migrations/20261125000100`–`20261125001200`.

**Architectural & Contradiction Reconciliation**:
- **Exact migration enum parity (`20261125000300`)**: Adds `"running"` to `CheckStatus` (`"pending" | "running" | "passed" | "failed"`) matching `public.resource_revisions.check_status`, `public.resource_files.check_status`, and `CheckRepo.ClaimJob`, and defines `CheckJobState` (`"queued" | "running" | "succeeded" | "failed"`) matching `public.file_check_jobs.state`.
- **Canonical client path (`blueprint/CHECKLIST.md`)**: Supersedes the earlier draft path `frontend/src/lib/types/api.ts` (`frontend/src/lib/api/identity.ts.md`).

## Imports
- None (pure TypeScript type and constant declarations; zero runtime external dependencies).

## Exports
```ts
// --- Standardized Envelopes (services/pkg/httputil/response.go) ---
export interface ErrorBody {
  code: string;
  message: string;
  request_id?: string;
  details?: Record<string, string>;
}

export interface ErrorResponse {
  error: ErrorBody;
}

export interface PageMeta {
  page: number;
  per_page: number;
  total?: number;
  has_more: boolean;
}

export interface ListResponse<T> {
  items: T[];
  pagination: PageMeta;
}

export interface ItemsResponse<T> {
  items: T[];
}

export interface PaginationQuery {
  page?: number;
  per_page?: number;
}

// --- Roles & Auth (services/identity-catalogue/internal/handler/catalogue.go, profile_repo.go) ---
export type RoleCode = "student" | "moderator" | "administrator";

export interface AllowedDomainsResponse {
  domains: string[];
}

// --- Profiles & Support (profile_repo.go, profile_service.go, profile.go) ---
export type ResidenceType = "hostellite" | "day_scholar";
export type SupportRequestCategory = "batch_correction" | "account_issue" | "feedback" | "other";
export type SupportRequestStatus = "pending" | "approved" | "rejected";

export interface ModeratorScope {
  programme_id: string;
  programme_name: string;
  admission_year: number;
  assigned_at: string;
}

export interface MyProfile {
  id: string;
  email: string;
  email_verified: boolean;
  has_profile: boolean;
  is_profile_complete: boolean;
  display_name: string;
  campus_id?: string;
  campus_code?: string;
  campus_name?: string;
  school_id?: string;
  school_abbreviation?: string;
  school_name?: string;
  programme_id?: string;
  programme_name?: string;
  admission_year?: number;
  year_tag?: string;
  section?: string;
  residence?: ResidenceType | string;
  show_section: boolean;
  show_residence: boolean;
  batch_self_changes: number;
  is_suspended: boolean;
  suspended_at?: string;
  suspension_reason?: string;
  roles: RoleCode[];
  moderator_scopes?: ModeratorScope[];
  created_at?: string;
  updated_at?: string;
}

export interface PublicProfile {
  id: string;
  display_name: string;
  campus_id?: string;
  campus_code?: string;
  school_id?: string;
  school_abbreviation?: string;
  programme_id?: string;
  programme_name?: string;
  admission_year?: number;
  year_tag?: string;
  section?: string;
  residence?: ResidenceType | string;
  published_resource_count: number;
  helpful_vote_total: number;
}

export interface UpsertProfileInput {
  display_name: string;
  programme_id?: string;
  admission_year?: number;
  section?: string | null;
  residence?: ResidenceType | null;
  show_section: boolean;
  show_residence: boolean;
}

export interface SupportRequest {
  id: string;
  user_id: string;
  category: SupportRequestCategory;
  requested_year?: number;
  reason: string;
  status: SupportRequestStatus;
  reviewed_by?: string;
  review_reason?: string;
  reviewed_at?: string;
  created_at: string;
}

export interface CreateSupportRequestInput {
  category: SupportRequestCategory;
  requested_year?: number;
  reason: string;
}

// --- Academic Catalogue & Requests (catalogue_repo.go, catalogue_service.go) ---
export type TermSeason = "Spring" | "Summer" | "Fall" | "Winter";
export type CatalogueRequestKind = "course" | "instructor" | "term" | "resource_type";
export type CatalogueRequestStatus = "pending_moderator" | "pending_admin" | "approved" | "rejected";
export type CatalogueReviewDecision = "pending_admin" | "approved" | "rejected";

export interface Campus {
  id: string;
  code: string;
  name: string;
  city: string;
  location?: string;
  is_active: boolean;
  created_at: string;
}

export interface School {
  id: string;
  campus_id: string;
  campus_code?: string;
  name: string;
  abbreviation: string;
  is_active: boolean;
  created_at: string;
}

export interface Programme {
  id: string;
  school_id: string;
  school_abbreviation?: string;
  campus_id?: string;
  name: string;
  duration_years: number;
  is_active: boolean;
  created_at: string;
}

export interface CourseAlias {
  id: string;
  course_id: string;
  alias: string;
  created_at: string;
}

export interface Course {
  id: string;
  school_id: string;
  school_abbreviation?: string;
  code: string;
  normalized_code: string;
  title: string;
  is_active: boolean;
  created_at: string;
}

export interface CourseDetail extends Course {
  aliases: CourseAlias[];
  programmes: Programme[];
}

export interface Instructor {
  id: string;
  name: string;
  description?: string;
  school_ids?: string[];
  is_active: boolean;
  created_at: string;
}

export interface Term {
  id: string;
  season: TermSeason;
  year: number;
  created_at: string;
}

export interface ResourceType {
  id: string;
  name: string;
  description?: string;
  is_active: boolean;
  created_at: string;
}

export interface CourseOffering {
  id: string;
  course_id: string;
  course_code: string;
  course_title: string;
  term_id?: string;
  term_season?: TermSeason;
  term_year?: number;
  instructor_id?: string;
  instructor_name?: string;
  created_at: string;
}

export interface Tag {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface CatalogueRequest {
  id: string;
  resource_id?: string;
  requester_id: string;
  requester_name?: string;
  programme_id: string;
  programme_name?: string;
  kind: CatalogueRequestKind;
  proposed_name: string;
  proposed_code?: string;
  details?: string;
  status: CatalogueRequestStatus;
  resolved_course_id?: string;
  resolved_instructor_id?: string;
  resolved_term_id?: string;
  resolved_resource_type_id?: string;
  reviewed_by?: string;
  reviewed_at?: string;
  review_reason?: string;
  created_at: string;
}

export interface CourseQueryParams extends PaginationQuery {
  school_id?: string;
  programme_id?: string;
  q?: string;
  include_inactive?: boolean;
}

export interface InstructorQueryParams extends PaginationQuery {
  school_id?: string;
  q?: string;
  include_inactive?: boolean;
}

export interface OfferingQueryParams extends PaginationQuery {
  course_id?: string;
  term_id?: string;
  instructor_id?: string;
}

export interface CatalogueRequestQueueQuery extends PaginationQuery {
  status?: CatalogueRequestStatus;
  programme_id?: string;
  kind?: CatalogueRequestKind;
}

export interface CreateCatalogueRequestInput {
  resource_id?: string;
  kind: CatalogueRequestKind;
  proposed_name: string;
  proposed_code?: string;
  details?: string;
}

export interface ReviewCatalogueRequestInput {
  decision: CatalogueReviewDecision;
  reason: string;
  resolved_id?: string;
}

// --- Resources, Uploads & Interactions (resource_repo.go, interaction_repo.go, upload_service.go, resource_service.go) ---
export type ResourceStatus =
  | "draft"
  | "processing"
  | "pending_review"
  | "published"
  | "changes_requested"
  | "rejected"
  | "hidden"
  | "archived"
  | "check_failed";

export type ContentKind = "files" | "link";
export type FileFormat = "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip";
export type CheckStatus = "pending" | "running" | "passed" | "failed";
export type CheckJobState = "queued" | "running" | "succeeded" | "failed";
export type StorageState = "quarantine" | "clean" | "deleted";
export type AntivirusResult = "pending" | "clean" | "infected" | "error";

export interface TagRef {
  id: string;
  name: string;
}

export interface ResourceFileView {
  id: string;
  revision_id: string;
  slot: number;
  original_name: string;
  byte_size: number;
  storage_state: StorageState;
  upload_completed_at?: string;
  detected_format?: FileFormat;
  sha256?: string;
  antivirus_result: AntivirusResult;
  check_status: CheckStatus;
  extracted_pages: number;
  duplicate_of_file_id?: string;
  created_at: string;
}

export interface ResourceRevisionView {
  id: string;
  resource_id: string;
  revision_number: number;
  content_kind: ContentKind;
  link_url?: string;
  sharing_rights_confirmed_at?: string;
  check_status: CheckStatus;
  check_job_state?: CheckJobState;
  check_last_error?: string;
  files: ResourceFileView[];
  created_at: string;
}

export interface LinkedCatalogueRequest {
  id: string;
  kind: CatalogueRequestKind;
  proposed_name: string;
  proposed_code?: string;
  status: CatalogueRequestStatus;
  review_reason?: string;
  resolved_id?: string;
  created_at: string;
  reviewed_at?: string;
}

export interface DuplicateFlagView {
  candidate_resource_id: string;
  candidate_title: string;
  similarity: number;
}

export interface ContributionSummary {
  id: string;
  title?: string;
  status: ResourceStatus;
  course_code?: string;
  course_title?: string;
  resource_type_name?: string;
  updated_at: string;
  published_at?: string;
}

export interface ContributionDetail {
  id: string;
  uploader_id: string;
  offering_id?: string;
  resource_type_id?: string;
  title?: string;
  description?: string;
  status: ResourceStatus;
  current_revision_id?: string;
  first_submitted_at?: string;
  pending_since?: string;
  published_at?: string;
  created_at: string;
  updated_at: string;
  tags: TagRef[];
  current_revision?: ResourceRevisionView;
  revisions: ResourceRevisionView[];
  catalogue_requests: LinkedCatalogueRequest[];
  duplicate_flags?: DuplicateFlagView[];
  last_review_action?: string;
  last_review_reason?: string;
}

export interface ResourceDetail {
  id: string;
  title: string;
  description?: string;
  status: ResourceStatus;
  uploader_id: string;
  uploader_name: string;
  uploader_year_tag?: string;
  offering_id: string;
  course_id: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  term_id?: string;
  term_season?: TermSeason;
  term_year?: number;
  instructor_id?: string;
  instructor_name?: string;
  resource_type_id: string;
  resource_type_name: string;
  content_kind: ContentKind;
  link_url?: string;
  files: ResourceFileView[];
  tags: TagRef[];
  helpful_count: number;
  bookmark_count: number;
  download_count: number;
  is_bookmarked: boolean;
  has_voted_helpful: boolean;
  has_reported: boolean;
  is_owner: boolean;
  published_at?: string;
  updated_at: string;
}

export interface RelatedResource {
  id: string;
  title: string;
  resource_type_name: string;
  term_season?: TermSeason;
  term_year?: number;
  instructor_name?: string;
  helpful_count: number;
  published_at: string;
}

export interface UploadQuotaStatus {
  used_today: number;
  daily_limit: number;
  remaining_today: number;
  timezone: string;
  upload_date: string;
}

export interface CreateDraftInput {
  offering_id?: string;
  resource_type_id?: string;
  title?: string;
  description?: string;
  tag_ids?: string[];
}

export interface UpdateDraftInput {
  offering_id?: string;
  resource_type_id?: string;
  title?: string;
  description?: string;
  tag_ids?: string[];
}

export interface EditMetadataInput {
  title: string;
  description?: string | null;
  tag_ids: string[];
}

export interface CreateRevisionInput {
  content_kind: ContentKind;
  link_url?: string;
  confirm_sharing_rights: boolean;
}

export interface CreateUploadSessionInput {
  slot: number;
  original_name: string;
  byte_size: number;
  content_type?: string;
}

export interface PresignedPut {
  url: string;
  method: string;
  headers?: Record<string, string>;
  expires_at: string;
}

export interface UploadSessionResponse {
  session_id: string;
  file_id: string;
  revision_id: string;
  slot: number;
  upload: PresignedPut;
  expires_at: string;
}

export interface SubmitInput {
  idempotency_key: string;
  revision_id?: string;
}

export interface SubmitResult {
  submission_id: string;
  resource: ContributionDetail;
}

export type DownloadDisposition = "attachment" | "inline";

export interface DownloadURLInput {
  disposition?: DownloadDisposition;
}

export interface DownloadURLResponse {
  download_id: string;
  file_id: string;
  url: string;
  expires_at: string;
  disposition: DownloadDisposition;
}

export interface BookmarkStatusResponse {
  resource_id: string;
  bookmarked: boolean;
}

export interface BookmarkItem {
  resource_id: string;
  title: string;
  course_code: string;
  course_title: string;
  resource_type_name: string;
  content_kind: ContentKind;
  helpful_count: number;
  published_at: string;
  bookmarked_at: string;
}

export interface HelpfulVoteResult {
  resource_id: string;
  helpful_count: number;
  has_voted_helpful: boolean;
}

export type ReportCategory =
  | "wrong_course"
  | "duplicate"
  | "broken_file_or_link"
  | "copyright"
  | "inappropriate"
  | "other";

export interface CreateReportInput {
  category: ReportCategory;
  details?: string;
}

export interface ReportResult {
  resource_id: string;
  reported: boolean;
  auto_hidden: boolean;
}

// --- Search (search_repo.go, search_service.go) ---
export type SearchSort = "relevance" | "newest" | "helpful";

export interface SearchQueryParams {
  q?: string;
  school_id?: string;
  programme_id?: string;
  course_id?: string;
  instructor_id?: string;
  type_id?: string;
  term_id?: string;
  format?: FileFormat;
  sort?: SearchSort;
  page?: number;
}

export interface SearchResultItem {
  id: string;
  title: string;
  description?: string;
  course_id: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  term_id?: string;
  term_season?: TermSeason;
  term_year?: number;
  instructor_id?: string;
  instructor_name?: string;
  resource_type_id: string;
  resource_type_name: string;
  content_kind: ContentKind;
  file_formats: FileFormat[];
  file_count: number;
  total_bytes: number;
  tags: string[];
  uploader_id: string;
  uploader_name: string;
  uploader_year_tag?: string;
  helpful_count: number;
  bookmark_count: number;
  download_count: number;
  is_bookmarked: boolean;
  has_voted_helpful: boolean;
  score: number;
  published_at: string;
}

export interface SearchSuggestion {
  kind: "course" | "instructor";
  id: string;
  label: string;
}

export interface NoResultQuerySummary {
  query: string;
  hit_count: number;
  last_seen: string;
}

// --- Moderation & Notifications (moderation_repo.go, notification_repo.go, notification.go) ---
export type ModerationDecision =
  | "published"
  | "changes_requested"
  | "rejected"
  | "hidden"
  | "archived";

export interface ModerationQueueQuery extends PaginationQuery {
  course_id?: string;
  school_id?: string;
}

export interface ModerationQueueItem {
  resource_id: string;
  title: string;
  status: ResourceStatus;
  uploader_id: string;
  uploader_name: string;
  uploader_year_tag?: string;
  course_id: string;
  course_code: string;
  course_title: string;
  school_abbreviation: string;
  term_season?: TermSeason;
  term_year?: number;
  instructor_name?: string;
  resource_type_name: string;
  content_kind: ContentKind;
  file_count: number;
  duplicate_count: number;
  pending_since: string;
  escalation_at: string;
  is_escalated: boolean;
  is_own_upload: boolean;
}

export interface ModerationFileDetail {
  id: string;
  slot: number;
  original_name: string;
  byte_size: number;
  storage_state: StorageState;
  detected_format?: FileFormat;
  sha256?: string;
  antivirus_result: AntivirusResult;
  check_status: CheckStatus;
  extracted_pages: number;
  extracted_preview?: string;
  duplicate_of_file_id?: string;
}

export interface ModerationDuplicateFlag {
  candidate_resource_id: string;
  candidate_title: string;
  candidate_status: ResourceStatus;
  similarity: number;
  created_at: string;
}

export interface ModerationReportItem {
  reporter_id: string;
  reporter_name: string;
  reason: string;
  created_at: string;
}

export interface ModerationAuditItem {
  id: string;
  actor_id?: string;
  actor_name?: string;
  action: string;
  reason?: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ModerationResourceDetail {
  resource_id: string;
  title: string;
  description?: string;
  status: ResourceStatus;
  uploader_id: string;
  uploader_name: string;
  uploader_year_tag?: string;
  offering_id: string;
  course_id: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  term_season?: TermSeason;
  term_year?: number;
  instructor_name?: string;
  resource_type_id: string;
  resource_type_name: string;
  revision_id: string;
  revision_number: number;
  content_kind: ContentKind;
  link_url?: string;
  tags: string[];
  files: ModerationFileDetail[];
  duplicate_flags: ModerationDuplicateFlag[];
  reports: ModerationReportItem[];
  audit_history: ModerationAuditItem[];
  pending_since?: string;
  escalation_at?: string;
  is_escalated: boolean;
  is_own_upload: boolean;
  published_at?: string;
  updated_at: string;
}

export interface HiddenResourceSummary {
  resource_id: string;
  title: string;
  uploader_id: string;
  uploader_name: string;
  course_code: string;
  course_title: string;
  report_count: number;
  last_hide_reason?: string;
  hidden_at?: string;
  updated_at: string;
}

export interface ReviewResourceInput {
  decision: ModerationDecision;
  reason?: string;
}

export interface NotificationItem {
  id: string;
  event_id: string;
  kind: string;
  topic: string;
  entity_id: string;
  resource_id?: string;
  resource_title?: string;
  course_id?: string;
  course_code?: string;
  course_title?: string;
  payload: Record<string, unknown>;
  is_read: boolean;
  read_at?: string;
  created_at: string;
}

export interface UnreadCountResponse {
  unread_count: number;
}

export interface MarkAllReadResponse {
  marked_count: number;
}

export interface NotificationPreferences {
  user_id: string;
  email_enabled: boolean;
}

export interface UpdatePreferencesInput {
  email_enabled: boolean;
}

export interface CourseFollowItem {
  course_id: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  followed_at: string;
}

// --- Admin (admin_repo.go, admin_service.go, admin.go) ---
export interface AllowedEmailDomain {
  id: string;
  domain: string;
  school_id?: string;
  is_active: boolean;
  created_at: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  email_verified: boolean;
  display_name: string;
  programme_id?: string;
  programme_name?: string;
  admission_year?: number;
  is_suspended: boolean;
  suspended_at?: string;
  suspension_reason?: string;
  roles: RoleCode[];
  moderator_scopes?: ModeratorScope[];
  created_at: string;
}

export interface AdminUserQuery extends PaginationQuery {
  q?: string;
  role?: RoleCode;
  is_suspended?: boolean;
  programme_id?: string;
}

export interface ModeratorScopeInput {
  programme_id: string;
  admission_year: number;
}

export interface SupportRequestAdminView extends SupportRequest {
  requester_name: string;
  requester_email: string;
}

export interface AdminSupportRequestQuery extends PaginationQuery {
  status?: SupportRequestStatus;
  category?: SupportRequestCategory;
}

export interface AuditLogEntry {
  id: string;
  actor_id?: string;
  actor_name?: string;
  entity_type: string;
  entity_id: string;
  action: string;
  reason?: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AuditLogQuery extends PaginationQuery {
  actor_id?: string;
  entity_type?: string;
  entity_id?: string;
  action?: string;
}

export interface NoResultSearchStat {
  query: string;
  hit_count: number;
  last_seen: string;
}

export interface AdminStats {
  total_users: number;
  verified_active_users: number;
  suspended_users: number;
  published_resources: number;
  pending_review_resources: number;
  hidden_resources: number;
  check_failed_resources: number;
  pending_support_requests: number;
  pending_catalogue_moderator: number;
  pending_catalogue_admin: number;
  top_no_result_searches: NoResultSearchStat[];
}

export interface ReasonRequest {
  reason: string;
}

export interface CreateCampusInput {
  code: string;
  name: string;
  city: string;
  location?: string;
  reason: string;
}

export interface UpdateCampusInput {
  name?: string;
  city?: string;
  location?: string | null;
  is_active?: boolean;
  reason: string;
}

export interface CreateSchoolInput {
  campus_id: string;
  name: string;
  abbreviation: string;
  reason: string;
}

export interface UpdateSchoolInput {
  name?: string;
  abbreviation?: string;
  is_active?: boolean;
  reason: string;
}

export interface CreateProgrammeInput {
  school_id: string;
  name: string;
  duration_years: number;
  reason: string;
}

export interface UpdateProgrammeInput {
  name?: string;
  duration_years?: number;
  is_active?: boolean;
  reason: string;
}

export interface CreateCourseInput {
  school_id: string;
  code: string;
  title: string;
  reason: string;
}

export interface UpdateCourseInput {
  code?: string;
  title?: string;
  is_active?: boolean;
  reason: string;
}

export interface LinkCourseProgrammeRequest {
  programme_id: string;
  reason: string;
}

export interface AddCourseAliasRequest {
  alias: string;
  reason: string;
}

export interface CreateInstructorInput {
  name: string;
  description?: string;
  school_ids: string[];
  reason: string;
}

export interface UpdateInstructorInput {
  name?: string;
  description?: string | null;
  is_active?: boolean;
  reason: string;
}

export interface LinkInstructorSchoolRequest {
  school_id: string;
  reason: string;
}

export interface CreateTermInput {
  season: TermSeason;
  year: number;
  reason: string;
}

export interface CreateOfferingInput {
  course_id: string;
  term_id?: string | null;
  instructor_id?: string | null;
  reason: string;
}

export interface MergeOfferingsInput {
  source_offering_id: string;
  target_offering_id: string;
  reason: string;
}

export interface MergeOfferingsResponse {
  reassigned_resources: number;
}

export interface CreateResourceTypeInput {
  name: string;
  description?: string;
  reason: string;
}

export interface UpdateResourceTypeInput {
  name?: string;
  description?: string | null;
  is_active?: boolean;
  reason: string;
}

export interface CreateAllowedDomainInput {
  domain: string;
  school_id?: string;
  reason: string;
}

export interface UpdateAllowedDomainInput {
  school_id?: string;
  clear_school?: boolean;
  is_active?: boolean;
  reason: string;
}

export interface CreateTagInput {
  name: string;
  reason: string;
}

export interface UpdateTagInput {
  name?: string;
  is_active?: boolean;
  reason: string;
}

export interface GrantRoleRequest {
  role_code: Exclude<RoleCode, "student">;
  reason: string;
}

export interface ReplaceModeratorScopesRequest {
  scopes: ModeratorScopeInput[];
  reason: string;
}

export interface ReviewSupportRequestInput {
  approve: boolean;
  reason: string;
}

// --- Shared Frontend Constants (UPL2, UPL8, SRCH6) ---
export const ALLOWED_FILE_EXTENSIONS = [".pdf", ".docx", ".pptx", ".xlsx", ".jpg", ".jpeg", ".png", ".zip"] as const;
export const MAX_UPLOAD_FILES = 5;
export const MAX_FILE_SIZE_BYTES = 26_214_400; // 25 MiB
```

## Connections to Other Files
| File | Relationship |
|---|---|
| `frontend/src/lib/api/client.ts` | Imports all request, query, and response interfaces plus upload validation constants (`import type * as Types` and value imports where needed) |
| `frontend/src/components/layout/AppShell.tsx` | Consumes `MyProfile`, `UnreadCountResponse` |
| `frontend/src/components/search/SearchBar.tsx` | Consumes `SearchSuggestion` |
| `frontend/src/components/resource/ResourceCard.tsx` | Consumes `SearchResultItem` |
| `frontend/src/components/resource/PreviewViewer.tsx` | Consumes `ResourceFileView`, `DownloadURLResponse`, `ContentKind` |
| `frontend/src/components/upload/UploadForm.tsx` | Consumes `ContributionDetail`, `Course`, `CourseOffering`, `Instructor`, `Term`, `ResourceType`, `Tag`, `UploadQuotaStatus`, `SubmitResult`, `ALLOWED_FILE_EXTENSIONS`, `MAX_UPLOAD_FILES`, `MAX_FILE_SIZE_BYTES` |
| `frontend/src/app/(auth)/register/page.tsx` & `frontend/src/app/onboarding/page.tsx` | Consume `AllowedDomainsResponse`, `Campus`, `School`, `Programme`, `UpsertProfileInput`, `MyProfile`, `ResidenceType` |
| `frontend/src/app/dashboard/page.tsx`, `search/page.tsx`, `resources/[id]/page.tsx`, `contribute/page.tsx`, `profile/page.tsx`, `users/[id]/page.tsx`, `notifications/page.tsx`, `moderator/page.tsx`, `admin/page.tsx` | Consume domain DTOs, enums, and `ListResponse<T>` / `PageMeta` |
| `services/pkg/httputil/response.go` & `services/pkg/storage/storage.go` | Define matching Go `ErrorResponse`, `PageMeta`, `ListResponse[T]`, `ItemsResponse[T]`, `PresignedPut`, and `MaxFileBytes` (`26,214,400`) |
| `services/identity-catalogue/internal/repository/{profile,catalogue,admin}_repo.go`, `services/identity-catalogue/internal/service/{profile,catalogue,admin}_service.go`, `services/identity-catalogue/internal/handler/{profile,catalogue,admin}.go` | Define matching Go JSON tags for profile, support, catalogue, domain, user, and admin endpoints |
| `services/resource/internal/repository/{resource,interaction}_repo.go`, `services/resource/internal/service/{upload,resource}_service.go`, `services/resource/internal/handler/{upload,resource,interaction}.go` | Define matching Go JSON tags for upload, revision, draft, resource detail, download, bookmark, vote, and report endpoints |
| `services/moderation-search/internal/repository/{moderation,search,notification}_repo.go`, `services/moderation-search/internal/service/{moderation,search,notification}_service.go`, `services/moderation-search/internal/handler/{moderation,search,notification}.go` | Define matching Go JSON tags for search, suggestions, moderation queue/detail/review, hidden/escalated resources, notifications, preferences, and course follows |

## Endpoints / Logic Owned
*(Type-definition module — owns no HTTP routes directly; provides static wire-protocol contracts for every `/api/v1/*` endpoint in `frontend/src/lib/api/client.ts`.)*

- **Wire-Protocol Contract Alignment**:
  - Uses snake_case JSON property names matching Go `json:"..."` struct tags 1:1 (`school_abbreviation`, `has_voted_helpful`, `is_profile_complete`, `reassigned_resources`, `pending_catalogue_moderator`, etc.).
  - Separates `ItemsResponse<T>` (unpaginated lists such as `campuses`, `schools`, `programmes`, `terms`, `resource-types`, `tags`, `allowed-domains`, `related`, `suggestions`), `ListResponse<T>` (paginated lists with `pagination: PageMeta`), and `AllowedDomainsResponse` (`{ domains: string[] }`).
  - Encodes `MAX_UPLOAD_FILES = 5`, `MAX_FILE_SIZE_BYTES = 26_214_400` (`25 MiB`), and `ALLOWED_FILE_EXTENSIONS` matching `UPL2`, `public.resource_files.byte_size`, and `services/pkg/storage/storage.go`.

## DB Tables & Columns Touched
- None directly (TypeScript compile-time contract module); mirrors PostgreSQL `public.*` tables/views and `CHECK` constraints across `supabase/migrations/20261125000100`–`20261125001200`:
  - Catalogue (`20261125000100`): `campuses`, `schools`, `programmes`, `courses`, `course_aliases`, `instructors`, `terms` (`season` IN `('Spring','Summer','Fall','Winter')`), `course_offerings`, `allowed_email_domains`, `resource_types`.
  - Profiles & Roles (`20261125000200`, `20261125000900`): `profiles` (`residence` IN `('hostellite','day_scholar')`), `profile_directory` (`year_tag`), `roles` (`student`, `moderator`, `administrator`), `moderator_scopes`, `support_requests` (`category` IN `('batch_correction','account_issue','feedback','other')`, `status` IN `('pending','approved','rejected')`).
  - Uploads & Checks (`20261125000300`): `tags`, `resources` (`status`), `resource_revisions` (`content_kind`, `check_status`), `resource_files` (`byte_size`, `storage_state`, `detected_format`, `antivirus_result`, `check_status`), `file_check_jobs` (`state`), `resource_duplicate_flags`, `upload_daily_usage`.
  - Moderation & Interactions (`20261125000400`, `20261125000500`, `20261125001100`): `catalogue_requests` (`kind`, `status`, `resolved_*_id`, `review_reason`), `audit_log`, `bookmarks`, `helpful_votes`, `resource_reports`.
  - Notifications & Search (`20261125000600`, `20261125000700`): `notifications`, `notification_preferences`, `course_follows`, `search_no_results`.

## Error Handling
- Strict discriminated union string types (`ResourceStatus`, `CheckStatus`, `CheckJobState`, `StorageState`, `AntivirusResult`, `FileFormat`, `RoleCode`, `ReportCategory`, `ModerationDecision`, `CatalogueRequestKind`, `CatalogueRequestStatus`, `CatalogueReviewDecision`, `SupportRequestCategory`, `SupportRequestStatus`, `SearchSort`, `DownloadDisposition`) ensure `npm run typecheck` (`tsc --noEmit`) catches invalid status/enum literals or omitted `reason` fields at compile time (`MNT2`).
- `ErrorResponse` and `ErrorBody` match `services/pkg/httputil/response.go` so `ApiError` in `frontend/src/lib/api/client.ts` parses backend error payloads safely without `any`.

## Config / Env Vars
- None directly.

## Test Notes
- Type-checked via `cd frontend && npm run typecheck` (`tsc --noEmit` with `strict: true`).
- Contract drift verification: every exported interface and union literal is cross-checked against its corresponding Go `json:"..."` struct tags and PostgreSQL `CHECK` constraints (`20261125000100`–`20261125001200`), confirming `CheckStatus` includes `"running"`, `CheckJobState` matches `file_check_jobs.state`, and `CreateDraftInput`/`UpdateDraftInput`/`EditMetadataInput` match `services/resource/internal/service/upload_service.go`.
