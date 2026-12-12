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


export type SystemRoleCode = "student" | "moderator" | "administrator";
/** System role codes plus custom role slugs (lowercase letters, digits and single hyphens, at most 40). */
export type RoleCode = SystemRoleCode | (string & {});
export type RoleModule = "browse" | "upload" | "review" | "catalogue" | "users" | "settings";
export interface RolePermission { module: RoleModule; can_view: boolean; can_edit: boolean; can_remove: boolean }
export interface RoleSummary {
  code: RoleCode;
  name: string;
  description?: string;
  is_system: boolean;
  permissions: RolePermission[];
  user_count: number;
  created_at?: string;
  updated_at?: string;
}
export interface ModuleFlags { view: boolean; edit: boolean; remove: boolean }
/** GET /me/permissions: effective flags per module plus built-in role markers. */
export interface MyPermissions { is_admin: boolean; is_moderator: boolean; has_custom_role: boolean; modules: Record<RoleModule, ModuleFlags> }
export interface CreateRoleInput { name: string; description?: string; permissions: RolePermission[]; reason: string }
export interface UpdateRoleInput { name?: string; description?: string | null; permissions?: RolePermission[]; reason: string }

export interface AllowedDomainsResponse {
  domains: string[];
}


export type ResidenceType = "hostellite" | "day_scholar";
export type SupportRequestCategory = "batch_correction" | "school_change" | "account_issue" | "feedback" | "other";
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
  locked_school_id?: string;
  approved_school_ids?: string[];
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
  /** Short-lived signed GET for the profile picture, or null when none is set. */
  avatar_url: string | null;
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
  /** Short-lived signed GET for the profile picture, or null when none is set. */
  avatar_url: string | null;
}

export type AvatarContentType = 'image/jpeg' | 'image/png' | 'image/webp';
export interface AvatarUploadInput {
  content_type: AvatarContentType;
  byte_size: number;
}
export interface AvatarUploadTarget {
  /** Pass to PUT /me/avatar after the signed PUT succeeds. */
  upload_key: string;
  upload: PresignedPut;
  expires_at: string;
}
export interface SetAvatarInput {
  upload_key: string;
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
  requested_school_id?: string;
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
  requested_school_id?: string;
  reason: string;
}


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
  reviewer_name?: string;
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
  reason?: string;
  resolved_id?: string;
  new_entry?: { name?: string; code?: string; season?: Term['season']; year?: number };
}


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
  /** Only in the uploader's own list: what the content check found in the current revision. */
  content_flags?: ('text' | 'image')[];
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
  /** Present once the content check has run. Says what held the current revision for a moderator; empty when nothing did. */
  content_flags?: ('text' | 'image')[];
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

export interface DashboardDay {
  date: string;
  new_files: number;
  downloads: number;
  bookmarks: number;
  actions: number;
}

export interface DashboardWeekTotals {
  new_files: number;
  downloads: number;
  bookmarks: number;
  actions: number;
}

export interface DashboardNewFile {
  resource_id: string;
  title: string;
  course_code: string;
  resource_type_name?: string;
  published_at: string;
}

export interface DashboardUploadCounts {
  published: number;
  in_review: number;
  changes_requested: number;
  total: number;
}

export interface DashboardStats {
  timezone: string;
  week_start: string;
  today: string;
  days: DashboardDay[];
  previous_week: DashboardWeekTotals;
  new_files_by_hour: number[][];
  new_files: DashboardNewFile[];
  uploads: DashboardUploadCounts;
  followed_courses: number;
  streak_days: number;
  /** Echo of the weeks_ago query: 0 is the current week. */
  weeks_ago: number;
}

/** Course, term and instructor chosen for an upload. Omit term_id or instructor_id when not known. */
export interface OfferingChoice {
  course_id: string;
  term_id?: string;
  instructor_id?: string;
}

export interface CreateDraftInput {
  offering_id?: string;
  /** Alternative to offering_id. The matching offering is found or created. */
  offering?: OfferingChoice;
  resource_type_id?: string;
  title?: string;
  description?: string;
  tag_ids?: string[];
}

export interface UpdateDraftInput {
  offering_id?: string;
  /** Alternative to offering_id. The matching offering is found or created. */
  offering?: OfferingChoice;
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

export interface ContentCheckResult {
  provider: 'local' | 'azure';
  text_score?: number;
  image_score?: number;
  flagged: boolean;
  text_threshold: number;
  image_threshold: number;
  action?: 'hold';
  checked_at: string;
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
  content_check?: ContentCheckResult;
  pending_since: string;
  escalation_at: string;
  is_escalated: boolean;
  is_own_upload: boolean;
}

export interface ReportsQuery extends PaginationQuery {
  programme_id?: string;
}

/** One recent report. Older rows stored free text and carry only `details`. */
export interface ReportedReason {
  category?: ReportCategory;
  details?: string;
  created_at: string;
}

export interface ReportedResourceItem {
  resource_id: string;
  title: string;
  status: "published" | "hidden";
  uploader_id: string;
  uploader_name: string;
  course_id: string;
  course_code: string;
  course_title: string;
  programme_names: string[];
  report_count: number;
  first_reported_at: string;
  last_reported_at: string;
  latest_reasons: ReportedReason[];
}

/** Body for POST /moderation/reports/{resourceId}/dismiss. */
export interface DismissReportsInput {
  reason: string;
}

export interface DismissReportsResult {
  resource_id: string;
  dismissed_count: number;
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
  resolved_at?: string;
  resolution_reason?: string;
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
  content_check?: ContentCheckResult;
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
  /** Where email goes now. */
  email_to: string;
  addresses: { email: string; verified: boolean }[];
}

export interface UpdatePreferencesInput {
  email_enabled: boolean;
  email_to?: string;
}

export interface CourseFollowItem {
  course_id: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  followed_at: string;
}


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
  entity_name?: string;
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
  pending_suspension_requests: number;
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

/** Student tag from the upload form: 2-24 chars of letters, digits, hyphen and single spaces; stored lowercase. */
export interface CreateStudentTagInput {
  name: string;
}

export interface UpdateTagInput {
  name?: string;
  is_active?: boolean;
  reason: string;
}

export interface GrantRoleRequest {
  /** Any existing role code except student. */
  role_code: RoleCode;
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


export const ALLOWED_FILE_EXTENSIONS = [".pdf", ".docx", ".pptx", ".xlsx", ".jpg", ".jpeg", ".png", ".zip"] as const;
export const MAX_UPLOAD_FILES = 5;
export const MAX_FILE_SIZE_BYTES = 26_214_400; // 25 MiB
export interface SessionTokens { access_token:string; refresh_token:string; expires_in:number; token_type:"bearer"; user:{id:string;email_verified:boolean}; }
export interface HookError { error:{http_code:number;message:string}; }

/** An account at or over a limit for held uploads or reports. Only resources the reviewer may open are listed. */
export interface FlaggedAccount {
  id: string;
  display_name: string;
  programme_name?: string;
  admission_year?: number;
  held_uploads: number;
  held_upload_limit: number;
  report_count: number;
  report_limit: number;
  flag_days: number;
  last_flagged_at: string;
  has_pending_request: boolean;
  resources: { id: string; title: string; status: ResourceStatus; held: boolean; report_count: number }[];
}

export interface SuspensionRequest {
  id: string;
  user_id: string;
  user_name: string;
  requested_by: string;
  requester_name: string;
  reason: string;
  held_uploads: number;
  report_count: number;
  status: SupportRequestStatus;
  reviewed_by?: string;
  reviewer_name?: string;
  review_reason?: string;
  reviewed_at?: string;
  created_at: string;
}
