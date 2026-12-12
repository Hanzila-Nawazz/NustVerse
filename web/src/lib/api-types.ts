export type Session = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: "bearer";
  user: { id: string; email_verified: boolean };
};

export type Verification =
  | { token_hash: string; type: "invite" | "magiclink" | "email_change" }
  | { token_hash: string; type: "signup" | "recovery"; password: string };

export type Page<T> = {
  items: T[];
  pagination: { page: number; per_page: number; total?: number; has_more: boolean };
};

export type Option = { id: string; name: string };
export type Campus = Option;
export type School = Option & { campus_id: string; abbreviation: string };
export type Programme = Option & { school_id: string; school_abbreviation?: string; campus_id?: string };
export type Course = { id: string; school_id: string; code: string; title: string };
export type CourseDetail = Course & { school_abbreviation?: string; aliases: { id: string; alias: string }[] };
export type Instructor = Option;
export type Term = { id: string; season: string; year: number };
export type Offering = { id: string; course_id: string; term_id?: string; instructor_id?: string;
  term_season?: string; term_year?: number; instructor_name?: string };

export type Catalogue = {
  campuses: Campus;
  schools: School;
  programmes: Programme;
  courses: Course;
  instructors: Instructor;
  terms: Term;
  "resource-types": Option;
  tags: Option;
  offerings: Offering;
};

export type Residence = "hostellite" | "day_scholar";

export type ProfileInput = {
  display_name: string;
  programme_id?: string;
  admission_year?: number;
  section?: string | null;
  residence?: Residence | null;
  show_section: boolean;
  show_residence: boolean;
};

export type Profile = ProfileInput & {
  email: string;
  is_profile_complete: boolean;
  locked_school_id?: string;
  approved_school_ids?: string[];
  /** Built-in role codes, for example student, moderator, administrator. */
  roles?: string[];
  campus_id?: string;
  school_id?: string;
  /** Signed GET valid for at most 300 seconds, or null. Refetch the profile for a fresh URL. */
  avatar_url?: string | null;
};

export type Format = "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip";

type ResourceFields = {
  id: string;
  title: string;
  description?: string;
  course_id: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  term_season?: string;
  term_year?: number;
  instructor_name?: string;
  uploader_id: string;
  uploader_name: string;
  uploader_year_tag?: string;
  resource_type_name: string;
  content_kind: "files" | "link";
  helpful_count: number;
  is_bookmarked: boolean;
  has_voted_helpful: boolean;
};

export type SearchResult = ResourceFields & {
  term_id?: string;
  resource_type_id: string;
  file_formats: Format[];
  total_bytes: number;
  published_at: string;
  tags: string[];
};

export type ResourceFile = {
  id: string;
  original_name: string;
  byte_size: number;
  detected_format?: Format;
  sha256?: string;
  upload_completed_at?: string;
  check_status: "pending" | "running" | "passed" | "failed";
};

export type ResourceDetail = ResourceFields & {
  link_url?: string;
  has_reported: boolean;
  is_owner?: boolean;
  updated_at: string;
  files: ResourceFile[];
  tags: Option[];
};

export type Bookmark = {
  resource_id: string;
  title: string;
  course_code: string;
  course_title: string;
  resource_type_name: string;
  content_kind: "files" | "link";
  bookmarked_at: string;
};

export type ResourceStatus =
  | "draft" | "processing" | "pending_review" | "published"
  | "changes_requested" | "rejected" | "hidden" | "archived" | "check_failed";

export type Contribution = {
  id: string;
  title?: string;
  status: ResourceStatus;
  description?: string;
  first_submitted_at?: string;
  /** Present once the content check has run. Empty when nothing was found. */
  content_flags?: ("text" | "image")[];
  offering_id?: string;
  resource_type_id?: string;
  tags: Option[];
  current_revision?: {
    id: string; check_status: ResourceFile["check_status"];
    content_kind: "files" | "link"; link_url?: string; files: ResourceFile[];
  };
  last_review_reason?: string;
};

export type Upload = {
  id: string;
  title?: string;
  status: ResourceStatus;
  course_code?: string;
  course_title?: string;
  published_at?: string;
  resource_type_name?: string;
  updated_at: string;
  content_flags?: ("text" | "image")[];
};

export type Notification = {
  id: string;
  kind: string;
  topic?: string;
  /** Present only while the resource is published or owned by the reader. */
  resource_id?: string;
  resource_title?: string;
  course_id?: string;
  course_code?: string;
  course_title?: string;
  payload: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
};

export type MetadataInput = { title: string; description: string; tag_ids: string[] };
export type DraftInput = MetadataInput & {
  offering: { course_id: string; term_id?: string; instructor_id?: string };
  resource_type_id: string;
};
export type RevisionInput = {
  content_kind: "files" | "link";
  link_url?: string;
  confirm_sharing_rights: boolean;
};

export type UploadTarget = {
  session_id: string;
  file_id: string;
  expires_at: string;
  upload: { url: string; method: "PUT"; headers: Record<string, string> };
};

export type Quota = { used_today: number; daily_limit: number; remaining_today: number };
export type ReportCategory = "wrong_course" | "duplicate" | "broken_file_or_link" | "copyright" | "inappropriate" | "other";

export type SearchSuggestion = { id: string; kind: "course" | "instructor"; label: string };
export type RelatedResource = Pick<SearchResult, "id" | "title" | "resource_type_name" | "term_season" | "term_year">;
export type SignedDownload = { url: string; expires_at: string; disposition: "attachment" | "inline" };

export type PublicProfile = {
  id: string; display_name: string; campus_code?: string; school_abbreviation?: string;
  programme_name?: string; admission_year?: number; year_tag?: string;
  section?: string; residence?: Residence; published_resource_count: number; helpful_vote_total: number;
  /** Signed GET valid for at most 300 seconds, or null. */
  avatar_url?: string | null;
};

export type AvatarContentType = "image/jpeg" | "image/png" | "image/webp";
export type AvatarUploadTarget = {
  upload_key: string;
  expires_at: string;
  upload: UploadTarget["upload"];
};

export type CatalogueRequestInput = {
  kind: "course" | "instructor" | "term" | "resource_type";
  proposed_name: string;
  proposed_code?: string;
  details?: string;
};

export type CatalogueRequest = CatalogueRequestInput & {
  id: string;
  status: "pending_moderator" | "pending_admin" | "approved" | "rejected";
  created_at: string;
  review_reason?: string;
};

export type SupportRequest = {
  id: string;
  category: "batch_correction" | "school_change" | "account_issue" | "feedback" | "other";
  requested_year?: number;
  reason: string;
  status: "pending" | "approved" | "rejected";
  review_reason?: string;
  created_at: string;
};

export type CourseFollow = {
  course_id: string; course_code: string; course_title: string;
  school_abbreviation: string; followed_at: string;
};

export type NotificationPreferences = {
  email_enabled: boolean;
  /** Where email goes now. */
  email_to: string;
  /** Every NUST address of the student, the account's own address first. */
  addresses: { email: string; verified: boolean }[];
};

/** GET /me/dashboard-stats: this week (Monday to Sunday) in the platform timezone. */
export type DashboardDay = { date: string; new_files: number; downloads: number; bookmarks: number; actions: number };
export type DashboardWeekTotals = { new_files: number; downloads: number; bookmarks: number; actions: number };
export type DashboardNewFile = {
  resource_id: string; title: string; course_code: string; resource_type_name?: string; published_at: string;
};
export type DashboardStats = {
  timezone: string; week_start: string; today: string;
  days: DashboardDay[];
  previous_week: DashboardWeekTotals;
  /** 7 rows (Monday first) of 24 hourly counts. */
  new_files_by_hour: number[][];
  new_files: DashboardNewFile[];
  uploads: { published: number; in_review: number; changes_requested: number; total: number };
  followed_courses: number;
  streak_days: number;
  /** Weeks back from the current week (0 to 8). Older local APIs may omit it. */
  weeks_ago?: number;
};

/** Areas a custom role can open. Built-in roles keep their fixed behaviour. */
export type RoleModule = "browse" | "upload" | "review" | "catalogue" | "users" | "settings";
export type RolePermission = { module: RoleModule; can_view: boolean; can_edit: boolean; can_remove: boolean };
export type RoleSummary = {
  code: string; name: string; description?: string; is_system: boolean;
  permissions: RolePermission[]; user_count: number; created_at?: string; updated_at?: string;
};
export type RoleInput = { name: string; description?: string | null; permissions: RolePermission[]; reason: string;
  expected?: { name: string; description: string | null; permissions: RolePermission[] } };
export type ModuleAccess = { view: boolean; edit: boolean; remove: boolean };
/** GET /me/permissions: effective access per module, plus the built-in staff roles. */
export type MyPermissions = {
  is_admin: boolean; is_moderator: boolean; has_custom_role: boolean;
  modules: Record<RoleModule, ModuleAccess>;
};
