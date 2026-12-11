export type Session = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: "bearer";
  user: { id: string; email_verified: boolean };
};

export type Verification =
  | { token_hash: string; type: "signup" | "invite" | "magiclink" | "email_change" }
  | { token_hash: string; type: "recovery"; password: string };

export type Page<T> = {
  items: T[];
  pagination: { page: number; per_page: number; total?: number; has_more: boolean };
};

export type Option = { id: string; name: string };
export type Campus = Option;
export type School = Option & { campus_id: string; abbreviation: string };
export type Programme = Option & { school_id: string };
export type Course = { id: string; school_id: string; code: string; title: string };
export type Instructor = Option;
export type Term = { id: string; season: string; year: number };
export type Offering = { id: string; course_id: string; term_id?: string; instructor_id?: string };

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

export type ProfileInput = {
  display_name: string;
  programme_id?: string;
  admission_year?: number;
  show_section: boolean;
  show_residence: boolean;
};

export type Profile = ProfileInput & {
  email: string;
  is_profile_complete: boolean;
  locked_school_id?: string;
  approved_school_ids?: string[];
  campus_id?: string;
  school_id?: string;
};

export type Format = "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip";

type ResourceFields = {
  id: string;
  title: string;
  description?: string;
  course_code: string;
  course_title: string;
  school_id: string;
  school_abbreviation: string;
  term_season?: string;
  term_year?: number;
  instructor_name?: string;
  uploader_name: string;
  uploader_year_tag?: string;
  resource_type_name: string;
  content_kind: "files" | "link";
  helpful_count: number;
  is_bookmarked: boolean;
  has_voted_helpful: boolean;
};

export type SearchResult = ResourceFields & {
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
  check_status: "pending" | "running" | "passed" | "failed";
};

export type ResourceDetail = ResourceFields & {
  link_url?: string;
  has_reported: boolean;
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
  current_revision?: { check_status: ResourceFile["check_status"] };
  last_review_reason?: string;
};

export type Upload = {
  id: string;
  title?: string;
  status: ResourceStatus;
  course_code?: string;
  resource_type_name?: string;
  updated_at: string;
};

export type Notification = {
  id: string;
  kind: string;
  resource_title?: string;
  course_title?: string;
  payload: Record<string, unknown>;
  is_read: boolean;
  created_at: string;
};

export type MetadataInput = { title: string; description: string; tag_ids: string[] };
export type DraftInput = MetadataInput & { offering_id: string; resource_type_id: string };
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
