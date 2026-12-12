import { ApiError, errorMessage, query, request } from "./api";
import { clearCatalogueCache } from "./catalogue";
import type { Format, MyPermissions, Page, RoleInput, RoleSummary } from "./api-types";

export type SystemRole = "student" | "moderator" | "administrator";
/** Built-in role codes plus any custom role code created by an administrator. */
export type Role = SystemRole | (string & {});
export type StaffArea = "review" | "admin";
export type ScopeInput = { programme_id: string; admission_year: number };
export type Scope = ScopeInput & { programme_name: string };
export type StaffProfile = {
  roles: Role[];
  moderator_scopes?: Scope[];
  is_suspended: boolean;
};

export function hasStaffAccess(profile: StaffProfile | undefined, area: StaffArea) {
  return !!profile && !profile.is_suspended && (
    profile.roles.includes("administrator") ||
    (area === "review" && profile.roles.includes("moderator"))
  );
}

type QueryValue = string | number | boolean | undefined;
type Paging = { page?: number; per_page?: number };
export function staffQuery(path: string, filters: Record<string, QueryValue>) {
  const pairs = Object.entries(filters).filter((pair): pair is [string, Exclude<QueryValue, undefined>] =>
    pair[1] !== undefined && pair[1] !== "");
  return pairs.length ? query(path, Object.fromEntries(pairs)) : path;
}

export function staffError(error: unknown, approvingOwnUpload = false) {
  if (error instanceof ApiError) {
    if (approvingOwnUpload && error.code === "forbidden") {
      return "You do not have access to this action. A different reviewer must approve your upload.";
    }
    if (error.code === "last_active_administrator") return "At least one active administrator is required.";
    if (error.code === "invalid_catalogue_resolution") return "Select an active catalogue entry linked to the requested programme or school where required.";
    if (error.code === "role_locked") return "Built-in roles cannot be changed or deleted.";
    if (error.code === "role_in_use") return "Remove this role from every user before deleting it.";
    if (error.code === "conflict") return "A role with this name already exists. Choose another name.";
    if (error.code === "roles_unavailable") return "Role management is not available on this server yet. Try again after the API update.";
    if (error.code === "school_change_domain_changed") return "The requester's email domain has changed. They must submit a new request.";
  }
  return errorMessage(error);
}

function get<T>(path: string, filters: Record<string, QueryValue> = {}, signal?: AbortSignal) {
  return request<T>(staffQuery(path, filters), { signal });
}

function write<T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) {
  // Staff edits can change the catalogue lists that students see.
  clearCatalogueCache();
  return request<T>(path, { method, body });
}

const segment = encodeURIComponent;

export type ResourceStatus = "draft" | "processing" | "pending_review" | "published" |
  "changes_requested" | "rejected" | "hidden" | "archived" | "check_failed";
export type ReviewDecision = "published" | "changes_requested" | "rejected" | "hidden" | "archived";
export type ContentCheck = {
  provider: string; text_score?: number; image_score?: number; flagged: boolean;
  text_threshold: number; image_threshold: number; action?: "hold"; checked_at: string;
};
type ReviewSummary = {
  resource_id: string; title: string; status: ResourceStatus; uploader_name: string;
  uploader_year_tag?: string; course_id: string; course_code: string; course_title: string;
  school_abbreviation: string; term_season?: string; term_year?: number; instructor_name?: string;
  resource_type_name: string; is_escalated: boolean; content_check?: ContentCheck;
};
export type QueueItem = ReviewSummary & { pending_since: string; is_own_upload: boolean; duplicate_count: number; file_count: number };
export type ReportCategory = "wrong_course" | "duplicate" | "broken_file_or_link" | "copyright" | "inappropriate" | "other";
export type ReportedResource = {
  resource_id: string; title: string; status: "published" | "hidden"; uploader_id: string; uploader_name: string;
  course_id: string; course_code: string; course_title: string; programme_names: string[];
  report_count: number; first_reported_at: string; last_reported_at: string;
  latest_reasons: { category?: ReportCategory; details?: string; created_at: string }[];
};
export type ReviewFile = {
  id: string; original_name: string; byte_size: number; detected_format?: Format;
  storage_state: "quarantine" | "clean" | "deleted"; antivirus_result: string;
  check_status: string; extracted_pages: number; extracted_preview?: string;
  sha256?: string; duplicate_of_file_id?: string;
};
export type ReviewDetail = ReviewSummary & {
  description?: string; revision_number: number; tags: string[]; files: ReviewFile[];
  link_url?: string; is_own_upload: boolean; pending_since?: string;
  escalation_at?: string; updated_at: string;
  duplicate_flags: { candidate_resource_id: string; candidate_title: string; similarity: number }[];
  reports: { reporter_id: string; reporter_name: string; reason: string; created_at: string }[];
};
export type AuditEntry = {
  id: string; actor_id?: string; actor_name?: string; entity_type: string; entity_id: string; entity_name?: string;
  action: string; reason?: string; details: Record<string, unknown>; created_at: string;
};
export type HiddenResource = { id: string; title: string; status: "hidden" | "archived"; course_code: string; updated_at: string };
export type CatalogueKind = "course" | "instructor" | "term" | "resource_type";
export type CatalogueRequestStatus = "pending_moderator" | "pending_admin" | "approved" | "rejected";
export type CatalogueDecision = "pending_admin" | "approved" | "rejected";
export type CatalogueRequest = {
  id: string; proposed_name: string; proposed_code?: string; programme_id: string;
  programme_name?: string; requester_id: string; requester_name?: string; kind: CatalogueKind; status: CatalogueRequestStatus;
  details?: string; created_at: string; resource_id?: string;
  reviewer_name?: string; reviewed_at?: string; review_reason?: string;
};

export type StaffUser = {
  id: string; email: string; display_name: string; roles: Role[]; is_suspended: boolean;
  programme_name?: string; email_verified: boolean; moderator_scopes?: Scope[];
  suspension_reason?: string;
};
export type SupportStatus = "pending" | "approved" | "rejected";
export type SupportCategory = "batch_correction" | "school_change" | "account_issue" | "feedback" | "other";
export type SupportRequest = {
  id: string; category: SupportCategory; status: SupportStatus; requester_name: string;
  requester_email: string; reason: string; review_reason?: string; requested_year?: number;
  requested_school_id?: string; created_at: string; reviewer_name?: string; reviewed_at?: string;
};
export type FlaggedAccount = {
  id: string; display_name: string; programme_name?: string; admission_year?: number;
  held_uploads: number; held_upload_limit: number; report_count: number; report_limit: number; flag_days: number;
  last_flagged_at: string; has_pending_request: boolean;
  resources: { id: string; title: string; status: ResourceStatus; held: boolean; report_count: number }[];
};
export type SuspensionRequest = {
  id: string; user_id: string; user_name: string; requester_name: string; reason: string; held_uploads: number; report_count: number;
  status: SupportStatus; created_at: string; reviewer_name?: string; reviewed_at?: string; review_reason?: string;
};
export type NoResultQuery = { query: string; hit_count: number; last_seen: string };
export type Stats = {
  total_users: number; verified_active_users: number; suspended_users: number;
  published_resources: number; pending_review_resources: number; hidden_resources: number;
  check_failed_resources: number; pending_support_requests: number; pending_suspension_requests: number; pending_catalogue_moderator: number;
  pending_catalogue_admin: number; top_no_result_searches: NoResultQuery[];
};
export type SettingValue = number | boolean | string | string[];
export type Setting = {
  key: string; value_type: "integer" | "number" | "boolean" | "enum_list" | "timezone" | "subject" | "template";
  value: SettingValue; default_value: SettingValue; description: string;
  min_value?: number; max_value?: number; allowed_values?: string[]; updated_at: string;
};

type Named = { name: string; is_active: boolean };
type CatalogueFields = {
  campuses: Named & { code: string; city: string; location?: string };
  schools: Named & { campus_id: string; campus_code?: string; abbreviation: string };
  programmes: Named & { school_id: string; school_abbreviation?: string; campus_id?: string; duration_years: number };
  courses: { title: string; code: string; school_id: string; school_abbreviation?: string; is_active: boolean };
  offerings: {
    course_id: string; course_code: string; course_title: string; term_id?: string;
    term_season?: string; term_year?: number; instructor_id?: string; instructor_name?: string;
  };
  instructors: Named & { school_ids?: string[]; description?: string };
  terms: { season: "Spring" | "Summer" | "Fall" | "Winter"; year: number };
  tags: Named;
  "resource-types": Named & { description?: string };
  domains: { domain: string; school_id?: string; is_active: boolean };
};
export type CatalogueSection = keyof CatalogueFields;
export type CatalogueRow<K extends CatalogueSection = CatalogueSection> = CatalogueFields[K] & { id: string };
export type CourseDetail = CatalogueRow<"courses"> & {
  aliases: { id: string; alias: string }[]; programmes: CatalogueRow<"programmes">[];
};
export type CataloguePayload = Record<string, string | number | boolean | string[] | null | Seen> & { reason: string; expected?: Seen };
/** Values shown when the form was opened; the API refuses the save if someone changed them since. */
export type Seen = Record<string, string | number | boolean | null>;
type CatalogueFilters = Paging & {
  include_inactive?: boolean; q?: string; school_id?: string; programme_id?: string;
  course_id?: string; campus_id?: string; term_id?: string; instructor_id?: string;
};
type LinkPayload =
  | { relation: "aliases"; alias: string }
  | { relation: "programmes"; programme_id: string }
  | { relation: "schools"; school_id: string };

function resourcePath(id: string) { return `/moderation/resources/${segment(id)}`; }

export const staffApi = {
  profile: (signal?: AbortSignal) => get<StaffProfile>("/me/profile", {}, signal),
  permissions: (signal?: AbortSignal) => get<MyPermissions>("/me/permissions", {}, signal),
  queue: (filters: Paging & { course_id?: string; school_id?: string }, escalated: boolean, signal?: AbortSignal) =>
    get<Page<QueueItem>>(escalated ? "/admin/moderation/escalated" : "/moderation/queue", filters, signal),
  reports: (filters: Paging & { programme_id?: string }, signal?: AbortSignal) =>
    get<Page<ReportedResource>>("/moderation/reports", filters, signal),
  dismissReports: (resourceId: string, reason: string) =>
    write<{ resource_id: string; dismissed_count: number }>("POST", `/moderation/reports/${segment(resourceId)}/dismiss`, { reason }),
  resource: (id: string, signal?: AbortSignal) => get<ReviewDetail>(resourcePath(id), {}, signal),
  history: (id: string, page: number, signal?: AbortSignal) =>
    get<Page<AuditEntry>>(`${resourcePath(id)}/history`, { page }, signal),
  preview: (id: string, file: string) =>
    write<{ url: string; expires_at: string }>("POST", `${resourcePath(id)}/files/${segment(file)}/preview-url`),
  review: (id: string, body: { decision: ReviewDecision; reason?: string }) =>
    write<{ resource_id: string; status: ResourceStatus }>("POST", `${resourcePath(id)}/review`, body),
  hidden: (page: number, signal?: AbortSignal) => get<Page<HiddenResource>>("/admin/resources/hidden", { page }, signal),
  removeResource: (id: string, reason: string) => write<void>("DELETE", `/admin/resources/${segment(id)}`, { reason }),
  catalogueRequests: (filters: Paging & { programme_id?: string; status?: CatalogueRequestStatus; kind?: CatalogueKind }, signal?: AbortSignal) =>
    get<Page<CatalogueRequest>>("/catalogue/requests/queue", filters, signal),
  reviewCatalogue: (id: string, body: {
    decision: CatalogueDecision; reason?: string; resolved_id?: string;
    new_entry?: { name?: string; code?: string; season?: string; year?: number };
  }) =>
    write<CatalogueRequest>("POST", `/catalogue/requests/${segment(id)}/review`, body),
  catalogue: <K extends CatalogueSection>(section: K, filters: CatalogueFilters, signal?: AbortSignal) =>
    get<Page<CatalogueRow<K>>>(section === "domains" ? "/admin/domains" : `/catalogue/${section}`, filters, signal),
  saveCatalogue: <K extends CatalogueSection>(section: K, body: CataloguePayload, id?: string) =>
    write<CatalogueRow<K>>(id ? "PATCH" : "POST", `/admin/${section}${id ? `/${segment(id)}` : ""}`, body),
  course: (id: string, signal?: AbortSignal) => get<CourseDetail>(`/catalogue/courses/${segment(id)}`, {}, signal),
  link: (id: string, { relation, ...body }: LinkPayload & { reason: string }) =>
    write<void>("POST", `/admin/${relation === "schools" ? "instructors" : "courses"}/${segment(id)}/${relation}`, body),
  unlink: (id: string, relation: LinkPayload["relation"], target: string, reason: string) =>
    write<void>("DELETE", `/admin/${relation === "schools" ? "instructors" : "courses"}/${segment(id)}/${relation}/${segment(target)}`, { reason }),
  mergeOfferings: (source_offering_id: string, target_offering_id: string, reason: string) =>
    write<{ reassigned_resources: number }>("POST", "/admin/offerings/merge", { source_offering_id, target_offering_id, reason }),
  stats: (signal?: AbortSignal) => get<Stats>("/admin/stats", {}, signal),
  users: (filters: Paging & { q?: string; role?: Role; is_suspended?: boolean; programme_id?: string }, signal?: AbortSignal) =>
    get<Page<StaffUser>>("/admin/users", filters, signal),
  grantRole: (id: string, role_code: Role, reason: string) =>
    write<StaffUser>("POST", `/admin/users/${segment(id)}/roles`, { role_code, reason }),
  revokeRole: (id: string, role: Role, reason: string) =>
    write<void>("DELETE", `/admin/users/${segment(id)}/roles/${segment(role)}`, { reason }),
  roles: async (signal?: AbortSignal) => {
    try {
      return await get<{ items: RoleSummary[] }>("/admin/roles", {}, signal);
    } catch (error) {
      // An API without role management answers 404; show a clear message instead of a generic failure.
      if (error instanceof ApiError && error.status === 404) throw new ApiError(404, "roles_unavailable", error.requestId);
      throw error;
    }
  },
  saveRole: (body: RoleInput, code?: string) =>
    write<RoleSummary>(code ? "PATCH" : "POST", `/admin/roles${code ? `/${segment(code)}` : ""}`, body),
  deleteRole: (code: string, reason: string) => write<void>("DELETE", `/admin/roles/${segment(code)}`, { reason }),
  roleUsers: (code: string, page: number, signal?: AbortSignal) =>
    get<Page<StaffUser>>(`/admin/roles/${segment(code)}/users`, { page }, signal),
  scopes: (id: string, scopes: ScopeInput[], seen: ScopeInput[], reason: string) =>
    write<StaffUser>("PUT", `/admin/users/${segment(id)}/moderator-scopes`, { scopes, expected: { scopes: seen }, reason }),
  suspension: (id: string, suspend: boolean, reason: string) =>
    write<StaffUser>("POST", `/admin/users/${segment(id)}/${suspend ? "suspend" : "unsuspend"}`, { reason }),
  support: (filters: Paging & { status?: SupportStatus; category?: SupportCategory }, signal?: AbortSignal) =>
    get<Page<SupportRequest>>("/admin/support-requests", filters, signal),
  reviewSupport: (id: string, approve: boolean, reason: string) =>
    write<SupportRequest>("POST", `/admin/support-requests/${segment(id)}/review`, { approve, reason }),
  flaggedAccounts: (page: number, signal?: AbortSignal) => get<Page<FlaggedAccount>>("/moderation/flagged-accounts", { page }, signal),
  requestSuspension: (id: string, reason: string) =>
    write<SuspensionRequest>("POST", `/moderation/flagged-accounts/${segment(id)}/suspension-requests`, { reason }),
  suspensionRequests: (filters: Paging & { status?: SupportStatus }, signal?: AbortSignal) =>
    get<Page<SuspensionRequest>>("/admin/suspension-requests", filters, signal),
  reviewSuspension: (id: string, approve: boolean, reason: string) =>
    write<SuspensionRequest>("POST", `/admin/suspension-requests/${segment(id)}/review`, { approve, reason }),
  audit: (filters: Paging & { actor_id?: string; entity_type?: string; entity_id?: string; action?: string }, signal?: AbortSignal) =>
    get<Page<AuditEntry>>("/admin/audit-logs", filters, signal),
  settings: (signal?: AbortSignal) => get<{ items: Setting[] }>("/admin/settings", {}, signal),
  saveSetting: (key: string, value: SettingValue, seen: SettingValue, reason: string) =>
    write<Setting>("PATCH", `/admin/settings/${segment(key)}`, { value, expected: { value: seen }, reason }),
  noResults: (page: number, signal?: AbortSignal) => get<Page<NoResultQuery>>("/admin/no-result-queries", { page }, signal),
};

export async function allStaffPages<T>(load: (page: number) => Promise<Page<T>>) {
  const items: T[] = [];
  for (let page = 1; page <= 500; page += 1) {
    const result = await load(page);
    items.push(...result.items);
    if (!result.pagination.has_more) return items;
  }
  throw new Error("The result exceeds the supported page range.");
}
