# `frontend/src/lib/api/client.ts`

## Purpose

Typed HTTP API client for all NustVerse Kong-fronted Go microservice endpoints (`/api/v1/*`) plus direct browser `PUT` uploads to presigned MinIO / Azure Blob quarantine URLs (`UPL4`, `PER2`, `SEC3`, `SEC6`). Attaches Supabase Auth Bearer tokens, parses standardized `ErrorResponse` JSON envelopes (`services/pkg/httputil/response.go`) into structured `ApiError` exceptions, handles `204 No Content`, supports SSR token injection via `INTERNAL_API_URL`, and exposes domain-grouped methods consumed by Next.js App Router pages, hooks, and UI components.

**Architectural & Contradiction Reconciliation**:
- **Canonical frontend API client (`blueprint/CHECKLIST.md`)**: Uses `/api/v1/*` routes, `apiRequest`, `ApiError` (`status`, `code`, `requestId`, `details`, `retryAfterSeconds`), `uploadFileToPresignedUrl`, and `@/lib/api/types` (`frontend/src/lib/api/types.ts`), superseding earlier split drafts (`frontend/src/lib/api/{identity,search,moderation,resource}.ts` and `@/lib/types/api`).
- **Exact Go router & handler parity**:
  - `api.profile.changeOwnBatch(admissionYear)` calls `POST /api/v1/me/batch` with `{ admission_year: admissionYear }` (matching `ChangeOwnBatchRequest` in `services/identity-catalogue/internal/handler/profile.go`).
  - `api.auth.getAllowedDomains()` defaults `accessToken` to `null` so unauthenticated `/register` calls omit `Authorization` cleanly.
  - `api.upload.submit()` forwards `input.idempotency_key` in both the JSON body and the `Idempotency-Key` header.
  - `DELETE` mutations requiring an audit `reason` (`unlinkCourseProgramme`, `deleteCourseAlias`, `unlinkInstructorSchool`, `revokeUserRole`, `permanentlyDeleteResource`) send both JSON `{ reason }` and `?reason=` query parameter so proxy layers that strip `DELETE` bodies work alongside `parseReasonFromDelete` in Go handlers.

---

## Imports

```ts
import { getAccessToken } from "@/lib/supabase/client";
import type * as Types from "@/lib/api/types";
```

---

## Exports

```ts
export interface RequestOptions {
  accessToken?: string | null;
  signal?: AbortSignal;
  idempotencyKey?: string;
  headers?: Record<string, string>;
  cache?: RequestCache;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly details?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    requestId?: string;
    details?: Record<string, string>;
    retryAfterSeconds?: number;
  });

  get isUnauthorized(): boolean;
  get isEmailNotVerified(): boolean;
  get isAccountSuspended(): boolean;
  get isProfileIncomplete(): boolean;
  get isForbidden(): boolean;
  get isRateLimited(): boolean;
}

export function resolveApiBaseUrl(): string;

export async function apiRequest<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  options?: RequestOptions & {
    query?: Record<string, string | number | boolean | undefined | null>;
    body?: unknown;
  }
): Promise<T>;

export async function uploadFileToPresignedUrl(
  presigned: Types.PresignedPut,
  file: File,
  options?: {
    onProgress?: (loaded: number, total: number) => void;
    signal?: AbortSignal;
  }
): Promise<void>;

export const api: {
  auth: {
    getAllowedDomains(opts?: RequestOptions): Promise<Types.AllowedDomainsResponse>;
  };
  profile: {
    getMe(opts?: RequestOptions): Promise<Types.MyProfile>;
    upsertMe(input: Types.UpsertProfileInput, opts?: RequestOptions): Promise<Types.MyProfile>;
    changeOwnBatch(admissionYear: number, opts?: RequestOptions): Promise<Types.MyProfile>;
    getPublicProfile(userId: string, opts?: RequestOptions): Promise<Types.PublicProfile>;
    createSupportRequest(input: Types.CreateSupportRequestInput, opts?: RequestOptions): Promise<Types.SupportRequest>;
    listMySupportRequests(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.SupportRequest>>;
  };
  catalogue: {
    listCampuses(includeInactive?: boolean, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.Campus>>;
    listSchools(params?: { campus_id?: string; include_inactive?: boolean }, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.School>>;
    listProgrammes(params?: { school_id?: string; include_inactive?: boolean }, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.Programme>>;
    listCourses(params?: Types.CourseQueryParams, opts?: RequestOptions): Promise<Types.ListResponse<Types.Course>>;
    getCourse(courseId: string, opts?: RequestOptions): Promise<Types.CourseDetail>;
    listInstructors(params?: Types.InstructorQueryParams, opts?: RequestOptions): Promise<Types.ListResponse<Types.Instructor>>;
    listTerms(opts?: RequestOptions): Promise<Types.ItemsResponse<Types.Term>>;
    listResourceTypes(includeInactive?: boolean, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.ResourceType>>;
    listOfferings(params?: Types.OfferingQueryParams, opts?: RequestOptions): Promise<Types.ListResponse<Types.CourseOffering>>;
    listTags(includeInactive?: boolean, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.Tag>>;
    createRequest(input: Types.CreateCatalogueRequestInput, opts?: RequestOptions): Promise<Types.CatalogueRequest>;
    listMyRequests(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.CatalogueRequest>>;
    listRequestQueue(params?: Types.CatalogueRequestQueueQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.CatalogueRequest>>;
    reviewRequest(requestId: string, input: Types.ReviewCatalogueRequestInput, opts?: RequestOptions): Promise<Types.CatalogueRequest>;
  };
  upload: {
    getMyQuota(opts?: RequestOptions): Promise<Types.UploadQuotaStatus>;
    listMyContributions(params?: Types.PaginationQuery & { status?: Types.ResourceStatus }, opts?: RequestOptions): Promise<Types.ListResponse<Types.ContributionSummary>>;
    getMyContribution(resourceId: string, opts?: RequestOptions): Promise<Types.ContributionDetail>;
    createDraft(input: Types.CreateDraftInput, opts?: RequestOptions): Promise<Types.ContributionDetail>;
    updateDraft(resourceId: string, input: Types.UpdateDraftInput, opts?: RequestOptions): Promise<Types.ContributionDetail>;
    deleteDraft(resourceId: string, opts?: RequestOptions): Promise<void>;
    editMetadata(resourceId: string, input: Types.EditMetadataInput, opts?: RequestOptions): Promise<Types.ContributionDetail>;
    createRevision(resourceId: string, input: Types.CreateRevisionInput, opts?: RequestOptions): Promise<Types.ResourceRevisionView>;
    createUploadSession(resourceId: string, revisionId: string, input: Types.CreateUploadSessionInput, opts?: RequestOptions): Promise<Types.UploadSessionResponse>;
    completeFileUpload(resourceId: string, revisionId: string, fileId: string, opts?: RequestOptions): Promise<Types.ResourceFileView>;
    removeDraftFile(resourceId: string, revisionId: string, fileId: string, opts?: RequestOptions): Promise<void>;
    submit(resourceId: string, input: Types.SubmitInput, opts?: RequestOptions): Promise<Types.SubmitResult>;
  };
  resources: {
    getDetail(resourceId: string, opts?: RequestOptions): Promise<Types.ResourceDetail>;
    listRelated(resourceId: string, limit?: number, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.RelatedResource>>;
    createDownloadUrl(resourceId: string, fileId: string, input?: Types.DownloadURLInput, opts?: RequestOptions): Promise<Types.DownloadURLResponse>;
    addBookmark(resourceId: string, opts?: RequestOptions): Promise<Types.BookmarkStatusResponse>;
    removeBookmark(resourceId: string, opts?: RequestOptions): Promise<void>;
    listMyBookmarks(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.BookmarkItem>>;
    addHelpfulVote(resourceId: string, opts?: RequestOptions): Promise<Types.HelpfulVoteResult>;
    removeHelpfulVote(resourceId: string, opts?: RequestOptions): Promise<Types.HelpfulVoteResult>;
    createReport(resourceId: string, input: Types.CreateReportInput, opts?: RequestOptions): Promise<Types.ReportResult>;
  };
  search: {
    searchResources(params: Types.SearchQueryParams, opts?: RequestOptions): Promise<Types.ListResponse<Types.SearchResultItem>>;
    suggest(q: string, opts?: RequestOptions): Promise<Types.ItemsResponse<Types.SearchSuggestion>>;
  };
  notifications: {
    list(params?: Types.PaginationQuery & { unread_only?: boolean }, opts?: RequestOptions): Promise<Types.ListResponse<Types.NotificationItem>>;
    unreadCount(opts?: RequestOptions): Promise<Types.UnreadCountResponse>;
    markRead(notificationId: string, opts?: RequestOptions): Promise<void>;
    markAllRead(opts?: RequestOptions): Promise<Types.MarkAllReadResponse>;
    getPreferences(opts?: RequestOptions): Promise<Types.NotificationPreferences>;
    updatePreferences(input: Types.UpdatePreferencesInput, opts?: RequestOptions): Promise<Types.NotificationPreferences>;
    listCourseFollows(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.CourseFollowItem>>;
    followCourse(courseId: string, opts?: RequestOptions): Promise<void>;
    unfollowCourse(courseId: string, opts?: RequestOptions): Promise<void>;
  };
  moderation: {
    listQueue(params?: Types.ModerationQueueQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.ModerationQueueItem>>;
    getDetail(resourceId: string, opts?: RequestOptions): Promise<Types.ModerationResourceDetail>;
    reviewResource(resourceId: string, input: Types.ReviewResourceInput, opts?: RequestOptions): Promise<void>;
  };
  admin: {
    createCampus(input: Types.CreateCampusInput, opts?: RequestOptions): Promise<Types.Campus>;
    updateCampus(id: string, input: Types.UpdateCampusInput, opts?: RequestOptions): Promise<Types.Campus>;
    createSchool(input: Types.CreateSchoolInput, opts?: RequestOptions): Promise<Types.School>;
    updateSchool(id: string, input: Types.UpdateSchoolInput, opts?: RequestOptions): Promise<Types.School>;
    createProgramme(input: Types.CreateProgrammeInput, opts?: RequestOptions): Promise<Types.Programme>;
    updateProgramme(id: string, input: Types.UpdateProgrammeInput, opts?: RequestOptions): Promise<Types.Programme>;
    createCourse(input: Types.CreateCourseInput, opts?: RequestOptions): Promise<Types.Course>;
    updateCourse(id: string, input: Types.UpdateCourseInput, opts?: RequestOptions): Promise<Types.Course>;
    linkCourseProgramme(courseId: string, input: Types.LinkCourseProgrammeRequest, opts?: RequestOptions): Promise<void>;
    unlinkCourseProgramme(courseId: string, programmeId: string, reason: string, opts?: RequestOptions): Promise<void>;
    addCourseAlias(courseId: string, input: Types.AddCourseAliasRequest, opts?: RequestOptions): Promise<Types.CourseAlias>;
    deleteCourseAlias(courseId: string, aliasId: string, reason: string, opts?: RequestOptions): Promise<void>;
    createInstructor(input: Types.CreateInstructorInput, opts?: RequestOptions): Promise<Types.Instructor>;
    updateInstructor(id: string, input: Types.UpdateInstructorInput, opts?: RequestOptions): Promise<Types.Instructor>;
    linkInstructorSchool(instructorId: string, input: Types.LinkInstructorSchoolRequest, opts?: RequestOptions): Promise<void>;
    unlinkInstructorSchool(instructorId: string, schoolId: string, reason: string, opts?: RequestOptions): Promise<void>;
    createTerm(input: Types.CreateTermInput, opts?: RequestOptions): Promise<Types.Term>;
    createOffering(input: Types.CreateOfferingInput, opts?: RequestOptions): Promise<Types.CourseOffering>;
    mergeOfferings(input: Types.MergeOfferingsInput, opts?: RequestOptions): Promise<Types.MergeOfferingsResponse>;
    createResourceType(input: Types.CreateResourceTypeInput, opts?: RequestOptions): Promise<Types.ResourceType>;
    updateResourceType(id: string, input: Types.UpdateResourceTypeInput, opts?: RequestOptions): Promise<Types.ResourceType>;
    listAllowedDomains(opts?: RequestOptions): Promise<Types.ItemsResponse<Types.AllowedEmailDomain>>;
    createAllowedDomain(input: Types.CreateAllowedDomainInput, opts?: RequestOptions): Promise<Types.AllowedEmailDomain>;
    updateAllowedDomain(id: string, input: Types.UpdateAllowedDomainInput, opts?: RequestOptions): Promise<Types.AllowedEmailDomain>;
    createTag(input: Types.CreateTagInput, opts?: RequestOptions): Promise<Types.Tag>;
    updateTag(id: string, input: Types.UpdateTagInput, opts?: RequestOptions): Promise<Types.Tag>;
    listUsers(params?: Types.AdminUserQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.AdminUserSummary>>;
    grantUserRole(userId: string, input: Types.GrantRoleRequest, opts?: RequestOptions): Promise<void>;
    revokeUserRole(userId: string, role: string, reason: string, opts?: RequestOptions): Promise<void>;
    replaceModeratorScopes(userId: string, input: Types.ReplaceModeratorScopesRequest, opts?: RequestOptions): Promise<void>;
    suspendUser(userId: string, input: Types.ReasonRequest, opts?: RequestOptions): Promise<void>;
    unsuspendUser(userId: string, input: Types.ReasonRequest, opts?: RequestOptions): Promise<void>;
    listSupportRequests(params?: Types.AdminSupportRequestQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.SupportRequestAdminView>>;
    reviewSupportRequest(requestId: string, input: Types.ReviewSupportRequestInput, opts?: RequestOptions): Promise<void>;
    listAuditLogs(params?: Types.AuditLogQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.AuditLogEntry>>;
    getStats(opts?: RequestOptions): Promise<Types.AdminStats>;
    listHiddenResources(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.HiddenResourceSummary>>;
    listEscalatedQueue(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.ModerationQueueItem>>;
    permanentlyDeleteResource(resourceId: string, reason: string, opts?: RequestOptions): Promise<void>;
    listNoResultQueries(params?: Types.PaginationQuery, opts?: RequestOptions): Promise<Types.ListResponse<Types.NoResultQuerySummary>>;
  };
};
```

Internal helpers:
```ts
function buildQueryString(query?: Record<string, string | number | boolean | undefined | null>): string;
function buildClientRequestId(): string;
```

---

## Connections to Other Files

| File | Relationship |
|---|---|
| `frontend/src/lib/supabase/client.ts` | Imports `getAccessToken()` to attach Supabase JWT `Authorization: Bearer <token>` on browser calls |
| `frontend/src/lib/api/types.ts` | Imports all request, query, and response TypeScript contracts |
| `infra/kong/kong.yml` | Routes `/api/v1/*` calls to upstream Go services (`identity-catalogue`, `resource`, `moderation-search`) |
| `services/identity-catalogue/internal/router/router.go` | Serves `api.auth.*`, `api.profile.*`, `api.catalogue.*`, and catalogue/user/support/audit `api.admin.*` (`:8081`) |
| `services/resource/internal/router/router.go` | Serves `api.upload.*` and `api.resources.*` (`:8082`) |
| `services/moderation-search/internal/router/router.go` | Serves `api.search.*`, `api.notifications.*`, `api.moderation.*`, and `listHiddenResources` / `listEscalatedQueue` / `permanentlyDeleteResource` / `listNoResultQueries` (`:8083`) |
| `services/pkg/storage/storage.go` | Defines `PresignedPut` contract consumed by `uploadFileToPresignedUrl` (targeting MinIO or Azure Blob SAS quarantine) |
| `frontend/src/components/layout/AppShell.tsx` & `frontend/src/app/**` | Consumes `api.*` and `ApiError` flags across all pages and components |

---

## Endpoints / Logic Owned

- **Base URL Resolution (`resolveApiBaseUrl`)**:
  - Server (`typeof window === "undefined"`): `(process.env.INTERNAL_API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "")`.
  - Browser: `(process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "")`.
- **Query Serialization (`buildQueryString`)**:
  - Skips `undefined`, `null`, and `""` values; serializes remaining key/value pairs with `URLSearchParams` (e.g., `?school_id=...&page=1`).
- **Token & Header Injection (`apiRequest`)**:
  - Resolves Bearer token: uses `options.accessToken` when provided as string (SSR Server Components), omits `Authorization` when `options.accessToken === null` (e.g., `api.auth.getAllowedDomains`), or calls `await getAccessToken()` in browser when `options.accessToken === undefined`.
  - Attaches `Accept: application/json`, `X-Request-Id: buildClientRequestId()` (`crypto.randomUUID()` with fallback), `Content-Type: application/json` when `body !== undefined`, and `Idempotency-Key` when `options.idempotencyKey` is set.
- **Route Mappings**:
  - `api.auth`: `GET /api/v1/auth/allowed-domains` (`accessToken: null` default).
  - `api.profile`: `GET /api/v1/me/profile`, `PUT /api/v1/me/profile`, `POST /api/v1/me/batch` (`{ admission_year }`), `GET /api/v1/users/{id}`, `POST /api/v1/me/support-requests`, `GET /api/v1/me/support-requests`.
  - `api.catalogue`: `GET /api/v1/catalogue/{campuses,schools,programmes,courses,courses/{id},instructors,terms,resource-types,offerings,tags}`, `POST /api/v1/catalogue/requests`, `GET /api/v1/me/catalogue-requests`, `GET /api/v1/catalogue/requests/queue`, `POST /api/v1/catalogue/requests/{id}/review`.
  - `api.upload`: `GET /api/v1/me/upload-quota`, `GET /api/v1/me/resources`, `GET /api/v1/resources/{id}/manage`, `POST /api/v1/resources/drafts`, `PATCH /api/v1/resources/{id}/draft`, `DELETE /api/v1/resources/{id}/draft`, `PATCH /api/v1/resources/{id}/metadata`, `POST /api/v1/resources/{id}/revisions`, `POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls`, `POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete`, `DELETE /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}`, `POST /api/v1/resources/{id}/submit` (`Idempotency-Key` header + body).
  - `api.resources`: `GET /api/v1/resources/{id}`, `GET /api/v1/resources/{id}/related`, `POST /api/v1/resources/{id}/files/{fileId}/download-url`, `PUT`/`DELETE /api/v1/resources/{id}/bookmark`, `GET /api/v1/me/bookmarks`, `PUT`/`DELETE /api/v1/resources/{id}/helpful`, `POST /api/v1/resources/{id}/reports`.
  - `api.search`: `GET /api/v1/search`, `GET /api/v1/search/suggestions`.
  - `api.notifications`: `GET /api/v1/me/notifications`, `GET /api/v1/me/notifications/unread-count`, `POST /api/v1/me/notifications/{id}/read`, `POST /api/v1/me/notifications/read-all`, `GET`/`PUT /api/v1/me/notification-preferences`, `GET /api/v1/me/course-follows`, `PUT`/`DELETE /api/v1/courses/{id}/follow`.
  - `api.moderation`: `GET /api/v1/moderation/queue`, `GET /api/v1/moderation/resources/{id}`, `POST /api/v1/moderation/resources/{id}/review`.
  - `api.admin`: `/api/v1/admin/{campuses,schools,programmes,courses,courses/{id}/programmes,courses/{id}/aliases,instructors,instructors/{id}/schools,terms,offerings,offerings/merge,resource-types,domains,tags,users,users/{id}/roles,users/{id}/moderator-scopes,users/{id}/suspend,users/{id}/unsuspend,support-requests,support-requests/{id}/review,audit-logs,stats,resources/hidden,moderation/escalated,resources/{id},no-result-queries}`.
- **Response Parsing & Direct Quarantine Upload (`uploadFileToPresignedUrl`)**:
  - `204 No Content` or empty `Content-Length: 0` returns `undefined as T`.
  - `uploadFileToPresignedUrl` uses `XMLHttpRequest` in browser (emitting `onProgress(loaded, total)` for files up to `25 MiB` per `UPL2`) or `fetch` fallback when `XMLHttpRequest` is unavailable, applies ONLY `presigned.headers` (never attaches Supabase Bearer JWT to MinIO/Azure Blob SAS URLs), supports `AbortSignal`, and rejects with `ApiError` on non-`2xx`.

---

## DB Tables & Columns Touched

- None directly; communicates over HTTP with Kong (`/api/v1/*`) and presigned quarantine storage (`BucketQuarantine` via `PUT`).

---

## Error Handling

- Non-`2xx` JSON responses parse `Types.ErrorResponse` (`{ error: { code, message, request_id, details } }`) and optional `Retry-After` integer header into `ApiError`.
- Non-JSON upstream error responses (e.g., Kong `502`/`504`) produce a fallback `ApiError` with HTTP status, generic `code` (`"upstream_error"`), and safe message.
- `ApiError` getters map exact backend error codes from `services/pkg/middleware/auth.go` and `ratelimit.go`:
  - `isUnauthorized`: `status === 401`
  - `isEmailNotVerified`: `status === 403 && code === "email_not_verified"`
  - `isAccountSuspended`: `status === 403 && code === "account_suspended"`
  - `isProfileIncomplete`: `status === 403 && code === "profile_incomplete"`
  - `isForbidden`: `status === 403 && code === "forbidden"`
  - `isRateLimited`: `status === 429`
- `AbortError` from cancelled `AbortSignal`s (such as debounced `SearchBar.tsx` queries) propagates untouched so callers can ignore aborted requests cleanly.

---

## Config / Env Vars

| Variable | Side | Default | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | Browser + SSR fallback | `http://127.0.0.1:8000` | Public Kong API gateway origin |
| `INTERNAL_API_URL` | Server-only (SSR) | unset | Internal Docker/Kubernetes Kong service origin (e.g., `http://kong:8000`) |

---

## Test Notes

- Unit tests (`src/lib/api/client.test.ts` via Vitest with mocked `fetch`, `XMLHttpRequest`, and `getAccessToken`):
  - Attaches `Authorization: Bearer <token>` and `X-Request-Id` on authenticated calls; omits `Authorization` when `accessToken: null` (`api.auth.getAllowedDomains`).
  - Sends `{ admission_year }` to `POST /api/v1/me/batch` in `api.profile.changeOwnBatch`.
  - Parses Go `ErrorResponse` (`422 validation_error` with `details`, `403 profile_incomplete`, `429 rate_limited` + `Retry-After`) into `ApiError` with matching boolean getters.
  - Handles `204 No Content` without calling `response.json()`.
  - Sends `Reason` in both JSON body and `?reason=` query fallback on admin `DELETE` endpoints.
  - `uploadFileToPresignedUrl` sends `PUT` with `presigned.headers`, omits Supabase Bearer token, emits `onProgress`, aborts cleanly via `AbortSignal`, and rejects on storage `403`.
  - `api.search.searchResources` strips `undefined`, `null`, and `""` query parameters.
