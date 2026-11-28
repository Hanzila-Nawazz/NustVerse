# `services/identity-catalogue/internal/handler/admin.go`

## Purpose

HTTP JSON handler layer for all privileged administrator operations in the `identity-catalogue` microservice (`ADM1`–`ADM5`, `AUTH1`, `CAT1`–`CAT6`, `MOD1`, `PROF5`, `PER4`, `SEC6`, `SEC7`): academic catalogue CRUD and unknown-offering merges, official email domain management, tag management, user directory listing, role and moderator scope assignment, account suspensions, support request review, audit log inspection, and platform statistics. Decodes strict JSON payloads and URL/query parameters via `httputil`, verifies authenticated `middleware.Actor` context, delegates validation and Redis cache invalidation to `service.AdminService`, and emits standardized JSON responses.

**Architectural & Contradiction Reconciliation**:
- **Canonical admin route ownership (`services/identity-catalogue/internal/router/router.go`)**: Owns all `/api/v1/admin/*` endpoints for catalogue, domains, tags, users/roles/moderator-scopes/suspensions, support requests, audit logs, and stats. (Resource-focused admin routes `/api/v1/admin/moderation/escalated`, `/api/v1/admin/resources/hidden`, `DELETE /api/v1/admin/resources/{id}`, and `/api/v1/admin/no-result-queries` live in `services/moderation-search`.)
- **Unified support routing (`handler/support.go`, `router/router.go`)**: `AdminHandler` owns `GET /api/v1/admin/support-requests` and `POST /api/v1/admin/support-requests/{id}/review` when `deps.Support == nil` in `cmd/server/main.go`.
- **Self-contained query helpers**: Declares `optionalTrimmedQuery`, `parseOptionalBoolQuery`, and `parseReasonFromDelete` locally in `admin.go` so compilation never depends on unexported helpers from `catalogue.go`.

---

## Imports

```go
import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/nustverse/nustverse/services/identity-catalogue/internal/repository"
	"github.com/nustverse/nustverse/services/identity-catalogue/internal/service"
	"github.com/nustverse/nustverse/services/pkg/db"
	"github.com/nustverse/nustverse/services/pkg/httputil"
	"github.com/nustverse/nustverse/services/pkg/middleware"
)
```

---

## Exports

```go
package handler

type AdminServicer interface {
	CreateCampus(ctx context.Context, actor middleware.Actor, in service.CreateCampusInput) (repository.Campus, error)
	UpdateCampus(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateCampusInput) (repository.Campus, error)
	CreateSchool(ctx context.Context, actor middleware.Actor, in service.CreateSchoolInput) (repository.School, error)
	UpdateSchool(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateSchoolInput) (repository.School, error)
	CreateProgramme(ctx context.Context, actor middleware.Actor, in service.CreateProgrammeInput) (repository.Programme, error)
	UpdateProgramme(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateProgrammeInput) (repository.Programme, error)
	CreateCourse(ctx context.Context, actor middleware.Actor, in service.CreateCourseInput) (repository.Course, error)
	UpdateCourse(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateCourseInput) (repository.Course, error)
	LinkCourseProgramme(ctx context.Context, actor middleware.Actor, courseID, programmeID uuid.UUID, reason string) error
	UnlinkCourseProgramme(ctx context.Context, actor middleware.Actor, courseID, programmeID uuid.UUID, reason string) error
	AddCourseAlias(ctx context.Context, actor middleware.Actor, courseID uuid.UUID, alias, reason string) (repository.CourseAlias, error)
	DeleteCourseAlias(ctx context.Context, actor middleware.Actor, courseID, aliasID uuid.UUID, reason string) error
	CreateInstructor(ctx context.Context, actor middleware.Actor, in service.CreateInstructorInput) (repository.Instructor, error)
	UpdateInstructor(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateInstructorInput) (repository.Instructor, error)
	LinkInstructorSchool(ctx context.Context, actor middleware.Actor, instructorID, schoolID uuid.UUID, reason string) error
	UnlinkInstructorSchool(ctx context.Context, actor middleware.Actor, instructorID, schoolID uuid.UUID, reason string) error
	CreateTerm(ctx context.Context, actor middleware.Actor, in service.CreateTermInput) (repository.Term, error)
	CreateOffering(ctx context.Context, actor middleware.Actor, in service.CreateOfferingInput) (repository.CourseOffering, error)
	MergeOfferings(ctx context.Context, actor middleware.Actor, in service.MergeOfferingsInput) (int64, error)
	CreateResourceType(ctx context.Context, actor middleware.Actor, in service.CreateResourceTypeInput) (repository.ResourceType, error)
	UpdateResourceType(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateResourceTypeInput) (repository.ResourceType, error)
	ListAllowedDomains(ctx context.Context, actor middleware.Actor) ([]repository.AllowedEmailDomain, error)
	CreateAllowedDomain(ctx context.Context, actor middleware.Actor, in service.CreateAllowedDomainInput) (repository.AllowedEmailDomain, error)
	UpdateAllowedDomain(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateAllowedDomainInput) (repository.AllowedEmailDomain, error)
	CreateTag(ctx context.Context, actor middleware.Actor, in service.CreateTagInput) (repository.Tag, error)
	UpdateTag(ctx context.Context, actor middleware.Actor, id uuid.UUID, in service.UpdateTagInput) (repository.Tag, error)
	ListUsers(ctx context.Context, actor middleware.Actor, filter repository.AdminUserFilter) ([]repository.AdminUserSummary, int64, error)
	GrantUserRole(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, roleCode, reason string) error
	RevokeUserRole(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, roleCode, reason string) error
	ReplaceModeratorScopes(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, scopes []repository.ModeratorScopeInput, reason string) error
	SuspendUser(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, reason string) error
	UnsuspendUser(ctx context.Context, actor middleware.Actor, targetUserID uuid.UUID, reason string) error
	ListSupportRequests(ctx context.Context, actor middleware.Actor, filter repository.SupportRequestFilter) ([]repository.SupportRequestAdminView, int64, error)
	ReviewSupportRequest(ctx context.Context, actor middleware.Actor, requestID uuid.UUID, in service.ReviewSupportRequestInput) error
	ListAuditLogs(ctx context.Context, actor middleware.Actor, filter repository.AuditLogFilter) ([]repository.AuditLogEntry, int64, error)
	GetAdminStats(ctx context.Context, actor middleware.Actor) (repository.AdminStats, error)
}

type ReasonRequest struct {
	Reason string `json:"reason"`
}

type LinkCourseProgrammeRequest struct {
	ProgrammeID uuid.UUID `json:"programme_id"`
	Reason      string    `json:"reason"`
}

type AddCourseAliasRequest struct {
	Alias  string `json:"alias"`
	Reason string `json:"reason"`
}

type LinkInstructorSchoolRequest struct {
	SchoolID uuid.UUID `json:"school_id"`
	Reason   string    `json:"reason"`
}

type GrantRoleRequest struct {
	RoleCode string `json:"role_code"`
	Reason   string `json:"reason"`
}

type ReplaceModeratorScopesRequest struct {
	Scopes []repository.ModeratorScopeInput `json:"scopes"`
	Reason string                           `json:"reason"`
}

type MergeOfferingsResponse struct {
	ReassignedResources int64 `json:"reassigned_resources"`
}

type AdminHandler struct {
	svc AdminServicer
}

func NewAdminHandler(svc AdminServicer) *AdminHandler

func (h *AdminHandler) CreateCampus(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateCampus(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateSchool(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateSchool(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateProgramme(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateProgramme(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateCourse(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateCourse(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) LinkCourseProgramme(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UnlinkCourseProgramme(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) AddCourseAlias(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) DeleteCourseAlias(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateInstructor(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateInstructor(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) LinkInstructorSchool(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UnlinkInstructorSchool(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateTerm(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateOffering(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) MergeOfferings(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateResourceType(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateResourceType(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) ListAllowedDomains(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateAllowedDomain(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateAllowedDomain(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) CreateTag(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UpdateTag(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) ListUsers(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) GrantUserRole(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) RevokeUserRole(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) ReplaceModeratorScopes(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) SuspendUser(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) UnsuspendUser(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) ListSupportRequests(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) ReviewSupportRequest(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) ListAuditLogs(w http.ResponseWriter, r *http.Request)
func (h *AdminHandler) GetAdminStats(w http.ResponseWriter, r *http.Request)
```

Internal helpers:
```go
func parseReasonFromDelete(w http.ResponseWriter, r *http.Request) (string, error)
func parseOptionalBoolQuery(r *http.Request, name string) (*bool, error)
func optionalTrimmedQuery(r *http.Request, name string) *string
```
*(Reuses package-local `actorOrUnauthorized(w, r)` from `services/identity-catalogue/internal/handler/profile.go`.)*

---

## Connections to Other Files

| File | Relationship |
|---|---|
| `services/identity-catalogue/internal/router/router.go` | Mounts all 36 handler methods under `/api/v1/admin/*` with `Authenticate + RequireCompleteProfile + RequireRole("administrator") + DefaultIPPolicy` |
| `services/identity-catalogue/cmd/server/main.go` | Constructs `handler.NewAdminHandler(adminSvc)` |
| `services/identity-catalogue/internal/service/admin_service.go` | Implements `AdminServicer`; defines `*Input` request structs and enforces validation, self-lockout rules, and Redis cache invalidation |
| `services/identity-catalogue/internal/repository/admin_repo.go` & `catalogue_repo.go` | Defines returned response structs (`Campus`, `School`, `Programme`, `Course`, `CourseAlias`, `Instructor`, `Term`, `CourseOffering`, `ResourceType`, `AllowedEmailDomain`, `Tag`, `AdminUserSummary`, `SupportRequestAdminView`, `AuditLogEntry`, `AdminStats`) |
| `services/identity-catalogue/internal/handler/profile.go` | Provides package-local `actorOrUnauthorized(w, r)` |
| `services/pkg/httputil/response.go` | Provides `DecodeJSON`, `ErrEmptyBody`, `ParseUUIDParam`, `ParseOptionalUUIDQuery`, `ParsePagination`, `WriteJSON`, `WriteNoContent`, `WriteAppError`, `ItemsResponse`, `ListResponse`, `PageMeta` |
| `services/pkg/middleware/auth.go` | Provides `middleware.Actor` extracted from context |
| `frontend/src/lib/api/client.ts` & `types.ts` | Consumes all endpoints under `api.admin.*` |
| `infra/kong/kong.yml` | Proxies `/api/v1/admin/*` (excluding search/moderation admin routes) to `identity-catalogue:8081` |

---

## Endpoints / Logic Owned

### Catalogue, Domains & Tags (`ADM1`, `AUTH1`, `CAT1`–`CAT6`)

| Method | Path | Request Shape (max body) | Success | Response Shape |
|---|---|---|---|---|
| `POST` | `/api/v1/admin/campuses` | `service.CreateCampusInput` (`32 KiB`) | `201 Created` | `repository.Campus` |
| `PATCH` | `/api/v1/admin/campuses/{id}` | `service.UpdateCampusInput` (`32 KiB`) | `200 OK` | `repository.Campus` |
| `POST` | `/api/v1/admin/schools` | `service.CreateSchoolInput` (`32 KiB`) | `201 Created` | `repository.School` |
| `PATCH` | `/api/v1/admin/schools/{id}` | `service.UpdateSchoolInput` (`32 KiB`) | `200 OK` | `repository.School` |
| `POST` | `/api/v1/admin/programmes` | `service.CreateProgrammeInput` (`32 KiB`) | `201 Created` | `repository.Programme` |
| `PATCH` | `/api/v1/admin/programmes/{id}` | `service.UpdateProgrammeInput` (`32 KiB`) | `200 OK` | `repository.Programme` |
| `POST` | `/api/v1/admin/courses` | `service.CreateCourseInput` (`32 KiB`) | `201 Created` | `repository.Course` |
| `PATCH` | `/api/v1/admin/courses/{id}` | `service.UpdateCourseInput` (`32 KiB`) | `200 OK` | `repository.Course` |
| `POST` | `/api/v1/admin/courses/{id}/programmes` | `LinkCourseProgrammeRequest` (`16 KiB`) | `204 No Content` | empty |
| `DELETE` | `/api/v1/admin/courses/{id}/programmes/{programmeId}` | `ReasonRequest` or `?reason=` | `204 No Content` | empty |
| `POST` | `/api/v1/admin/courses/{id}/aliases` | `AddCourseAliasRequest` (`16 KiB`) | `201 Created` | `repository.CourseAlias` |
| `DELETE` | `/api/v1/admin/courses/{id}/aliases/{aliasId}` | `ReasonRequest` or `?reason=` | `204 No Content` | empty |
| `POST` | `/api/v1/admin/instructors` | `service.CreateInstructorInput` (`64 KiB`) | `201 Created` | `repository.Instructor` |
| `PATCH` | `/api/v1/admin/instructors/{id}` | `service.UpdateInstructorInput` (`32 KiB`) | `200 OK` | `repository.Instructor` |
| `POST` | `/api/v1/admin/instructors/{id}/schools` | `LinkInstructorSchoolRequest` (`16 KiB`) | `204 No Content` | empty |
| `DELETE` | `/api/v1/admin/instructors/{id}/schools/{schoolId}` | `ReasonRequest` or `?reason=` | `204 No Content` | empty |
| `POST` | `/api/v1/admin/terms` | `service.CreateTermInput` (`16 KiB`) | `201 Created` | `repository.Term` |
| `POST` | `/api/v1/admin/offerings` | `service.CreateOfferingInput` (`16 KiB`) | `201 Created` | `repository.CourseOffering` |
| `POST` | `/api/v1/admin/offerings/merge` | `service.MergeOfferingsInput` (`16 KiB`) | `200 OK` | `MergeOfferingsResponse` |
| `POST` | `/api/v1/admin/resource-types` | `service.CreateResourceTypeInput` (`32 KiB`) | `201 Created` | `repository.ResourceType` |
| `PATCH` | `/api/v1/admin/resource-types/{id}` | `service.UpdateResourceTypeInput` (`32 KiB`) | `200 OK` | `repository.ResourceType` |
| `GET` | `/api/v1/admin/domains` | None | `200 OK` | `httputil.ItemsResponse[repository.AllowedEmailDomain]` |
| `POST` | `/api/v1/admin/domains` | `service.CreateAllowedDomainInput` (`16 KiB`) | `201 Created` | `repository.AllowedEmailDomain` |
| `PATCH` | `/api/v1/admin/domains/{id}` | `service.UpdateAllowedDomainInput` (`16 KiB`) | `200 OK` | `repository.AllowedEmailDomain` |
| `POST` | `/api/v1/admin/tags` | `service.CreateTagInput` (`16 KiB`) | `201 Created` | `repository.Tag` |
| `PATCH` | `/api/v1/admin/tags/{id}` | `service.UpdateTagInput` (`16 KiB`) | `200 OK` | `repository.Tag` |

### Users, Roles, Scopes, Support, Audit & Stats (`ADM2`–`ADM5`, `MOD1`, `PROF5`)

| Method | Path | Request / Query Shape | Success | Response Shape |
|---|---|---|---|---|
| `GET` | `/api/v1/admin/users` | `?q=&role=&is_suspended=&programme_id=&page=&per_page=` (`default 20, max 100`) | `200 OK` | `httputil.ListResponse[repository.AdminUserSummary]` |
| `POST` | `/api/v1/admin/users/{id}/roles` | `GrantRoleRequest` (`16 KiB`) | `204 No Content` | empty |
| `DELETE` | `/api/v1/admin/users/{id}/roles/{role}` | `{role}` path + `ReasonRequest` or `?reason=` | `204 No Content` | empty |
| `PUT` | `/api/v1/admin/users/{id}/moderator-scopes` | `ReplaceModeratorScopesRequest` (`64 KiB`) | `204 No Content` | empty |
| `POST` | `/api/v1/admin/users/{id}/suspend` | `ReasonRequest` (`16 KiB`) | `204 No Content` | empty |
| `POST` | `/api/v1/admin/users/{id}/unsuspend` | `ReasonRequest` (`16 KiB`) | `204 No Content` | empty |
| `GET` | `/api/v1/admin/support-requests` | `?status=&category=&page=&per_page=` (`default 20, max 50`) | `200 OK` | `httputil.ListResponse[repository.SupportRequestAdminView]` |
| `POST` | `/api/v1/admin/support-requests/{id}/review` | `service.ReviewSupportRequestInput` (`16 KiB`) | `204 No Content` | empty |
| `GET` | `/api/v1/admin/audit-logs` | `?actor_id=&entity_type=&entity_id=&action=&page=&per_page=` (`default 20, max 100`) | `200 OK` | `httputil.ListResponse[repository.AuditLogEntry]` |
| `GET` | `/api/v1/admin/stats` | None | `200 OK` | `repository.AdminStats` |

- **`parseReasonFromDelete`**: attempts `httputil.DecodeJSON(w, r, &req, 16<<10)`. If `errors.Is(err, httputil.ErrEmptyBody)` or `errors.Is(err, io.EOF)`, falls back to `strings.TrimSpace(r.URL.Query().Get("reason"))` so proxies/clients that strip `DELETE` bodies succeed while malformed/unknown-field JSON still returns `400 invalid_json`.
- **Non-nil slice normalization**: `ListAllowedDomains`, `ListUsers`, `ListSupportRequests`, and `ListAuditLogs` convert `nil` slices to empty typed slices (`[]T{}`) before calling `httputil.WriteJSON`.

---

## DB Tables & Columns Touched

- None directly; delegates through `AdminService` -> `AdminRepo` (`services/identity-catalogue/internal/repository/admin_repo.go`) to `public.campuses`, `public.schools`, `public.programmes`, `public.courses`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.instructor_schools`, `public.terms`, `public.course_offerings`, `public.resource_types`, `public.allowed_email_domains`, `public.tags`, `public.profiles`, `public.user_roles`, `public.moderator_scopes`, `public.support_requests`, `public.audit_log`, `public.search_no_results`, `public.resources`, `public.catalogue_requests`, `auth.users`, and `app_private.review_support_request`.

---

## Error Handling

- Missing `Actor` returns `401 unauthorized` via `actorOrUnauthorized`.
- Invalid UUID params (`{id}`, `{programmeId}`, `{aliasId}`, `{schoolId}`, `?programme_id=`, `?actor_id=`, `?entity_id=`), invalid booleans (`?is_suspended=maybe`), invalid pagination, or malformed/unknown-field/oversized JSON return `400`/`413`/`415` via `httputil.WriteAppError`.
- Domain/service errors (`403 forbidden`, `404 not_found`, `409 conflict`, `422 validation_error`, `500`/`503`) pass through `httputil.WriteAppError` without leaking raw SQL details (`SEC6`).

---

## Config / Env Vars

- None directly.

---

## Test Notes

- Handler unit tests (`admin_test.go` using `net/http/httptest` and mock `AdminServicer`):
  - Every handler returns `401` when `Actor` is missing from request context.
  - `CreateCampus` returns `201 Created` on valid payload and rejects unknown fields (`400`) or wrong `Content-Type` (`415`).
  - `ListAllowedDomains` returns `{"items": []}` (never `null`) on empty slice.
  - `UnlinkCourseProgramme`, `DeleteCourseAlias`, `UnlinkInstructorSchool`, and `RevokeUserRole` accept `reason` from either a JSON `DELETE` body or `?reason=` query parameter and return `204 No Content`, while rejecting malformed JSON bodies (`400`).
  - `ListUsers` rejects `?is_suspended=maybe` (`400 validation_error`), parses `?programme_id=`, and returns `{"items": [], "pagination": {...}}` when empty.
  - `MergeOfferings` returns `200 OK` with `{"reassigned_resources": 4}` and propagates `422` when offerings belong to different courses.
  - `RevokeUserRole` and `SuspendUser` propagate `409 conflict` on self-lockout attempts.
