# Blueprint: `services/identity-catalogue/internal/handler/catalogue.go`

## Purpose

HTTP handler for the **academic catalogue** and **email domain** read endpoints of the
`identity-catalogue` service. Exposes the catalogued academic entities (campuses,
schools, programmes, courses, instructors, terms, resource types) and the allowed-email
domain checker as authenticated, read-only JSON APIs.

Responsibilities:
- Serve browse / search endpoints for the catalogue tables (`campuses`, `schools`,
  `programmes`, `courses` with alias search, `instructors`, `terms`, `resource_types`)
  so the frontend can populate dropdowns on registration, onboarding, upload, and profile
  forms (CAT1–6, SRCH1–2).
- Serve `GET /identity/domains/check?email=` to check whether a registrant's email domain
  is in `allowed_email_domains` (AUTH1). The domain is extracted server-side from the email
  address; the full email is never logged.
- **Not responsible for**: creating, updating, or deactivating catalogue entries (those
  belong to the admin handler `services/identity-catalogue/internal/handler/admin.go`);
  catalogue request submission or review (handled by moderation-search and the upload flow).
- All endpoints require a valid JWT (enforced by `services/pkg/middleware/auth.go`); the
  JWT middleware populates the actor UUID in context. No role restriction beyond
  "authenticated student with a complete profile" (verified in middleware).

---

## Package

```go
package handler
```

---

## Imports

```go
import (
    "net/http"
    "strings"

    "github.com/nustverse/identity-catalogue/internal/model"   // model/catalogue.go
    "github.com/nustverse/identity-catalogue/internal/service" // service/catalogue.go
    pkgerr "github.com/nustverse/services/pkg/errors"          // services/pkg/errors/errors.go
    "github.com/nustverse/services/pkg/httputil"               // services/pkg/httputil/response.go
)
```

---

## Exports

### Handler type

```go
// CatalogueHandler serves read-only catalogue and domain-check endpoints.
type CatalogueHandler struct {
    svc CatalogueService
}

// CatalogueService is the interface this handler depends on.
// Implemented by services/identity-catalogue/internal/service/catalogue.go.
type CatalogueService interface {
    ListCampuses(ctx context.Context) ([]*model.Campus, error)
    ListSchools(ctx context.Context, campusID string) ([]*model.School, error)
    ListProgrammes(ctx context.Context, schoolID string) ([]*model.Programme, error)
    ListCourses(ctx context.Context, schoolID, query string) ([]*model.Course, error)
    ListInstructors(ctx context.Context, schoolID, query string) ([]*model.Instructor, error)
    ListTerms(ctx context.Context) ([]*model.Term, error)
    ListResourceTypes(ctx context.Context) ([]*model.ResourceType, error)
    CheckEmailDomain(ctx context.Context, email string) (bool, error)
}

// NewCatalogueHandler creates a CatalogueHandler.
func NewCatalogueHandler(svc CatalogueService) *CatalogueHandler
```

### Route registration

```go
// Register wires routes onto the provided router mux.
// Called from services/identity-catalogue/internal/router/router.go.
func (h *CatalogueHandler) Register(mux *http.ServeMux)
```

### Internal route handlers

```go
func (h *CatalogueHandler) handleListCampuses(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleListSchools(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleListProgrammes(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleListCourses(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleListInstructors(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleListTerms(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleListResourceTypes(w http.ResponseWriter, r *http.Request)
func (h *CatalogueHandler) handleCheckDomain(w http.ResponseWriter, r *http.Request)
```

---

## Endpoints

### `GET /identity/catalogue/campuses`

**Auth**: JWT required (via middleware).

**Query params**: none.

**Success `200 OK`**:
```json
{
  "data": [
    {
      "id": "uuid",
      "code": "H-12",
      "name": "NUST Main Campus",
      "city": "Islamabad",
      "location": "H-12 Sector",
      "is_active": true
    }
  ]
}
```

---

### `GET /identity/catalogue/schools`

**Query params**:
- `campusId` (required uuid) — filter by campus.

**Success `200 OK`**:
```json
{
  "data": [
    {
      "id": "uuid",
      "campus_id": "uuid",
      "name": "School of Electrical Engineering and Computer Science",
      "abbreviation": "SEECS",
      "is_active": true
    }
  ]
}
```

**Error `422`** if `campusId` is missing or not a valid UUID.

---

### `GET /identity/catalogue/programmes`

**Query params**:
- `schoolId` (required uuid).

**Success `200 OK`**:
```json
{
  "data": [
    {
      "id": "uuid",
      "school_id": "uuid",
      "name": "BE Software Engineering",
      "duration_years": 4,
      "is_active": true
    }
  ]
}
```

---

### `GET /identity/catalogue/courses`

**Query params**:
- `schoolId` (required uuid) — filter to courses owned by this school.
- `q` (optional string, 1–60 chars) — search by normalized code, title, or alias
  (SRCH1–2). Normalized by stripping spaces/hyphens and uppercasing before the
  DB query.

**Success `200 OK`**:
```json
{
  "data": [
    {
      "id": "uuid",
      "school_id": "uuid",
      "code": "CS 330",
      "normalized_code": "CS330",
      "title": "Data Structures and Algorithms",
      "is_active": true
    }
  ]
}
```

---

### `GET /identity/catalogue/instructors`

**Query params**:
- `schoolId` (required uuid).
- `q` (optional string, 1–60 chars) — ILIKE search on `instructors.name`.

**Success `200 OK`**:
```json
{
  "data": [
    {
      "id": "uuid",
      "name": "Dr. Ali Hassan",
      "description": null,
      "is_active": true
    }
  ]
}
```

---

### `GET /identity/catalogue/terms`

**Query params**: none.

**Success `200 OK`** — ordered by `year DESC, season`:
```json
{
  "data": [
    { "id": "uuid", "season": "Fall", "year": 2026 },
    { "id": "uuid", "season": "Spring", "year": 2026 }
  ]
}
```

---

### `GET /identity/catalogue/resource-types`

**Query params**: none. Returns active types only.

**Success `200 OK`**:
```json
{
  "data": [
    {
      "id": "uuid",
      "name": "Past Paper",
      "description": "Exam papers from previous semesters",
      "is_active": true
    }
  ]
}
```

---

### `GET /identity/domains/check`

**Query params**:
- `email` (required, URL-encoded) — the registrant's email address.

The handler extracts the domain by splitting on `@` and passes it to
`CatalogueService.CheckEmailDomain`. The raw email and full domain are **not logged**
(SEC8 — private email).

**Success `200 OK`**:
```json
{ "allowed": true, "domain": "seecs.edu.pk" }
```
or
```json
{ "allowed": false, "domain": "gmail.com" }
```

**Error `422`** if `email` is missing or malformed (no `@` character).

---

## Request validation

| Endpoint | Validation | Error |
|---|---|---|
| `/schools` | `campusId` present and valid UUID | 422 |
| `/programmes` | `schoolId` present and valid UUID | 422 |
| `/courses` | `schoolId` present and valid UUID; `q` ≤ 60 chars | 422 |
| `/instructors` | `schoolId` present and valid UUID; `q` ≤ 60 chars | 422 |
| `/domains/check` | `email` contains exactly one `@` | 422 |

---

## DB tables touched (via service → repository)

| Table | Columns | Operation |
|---|---|---|
| `campuses` | `id`, `code`, `name`, `city`, `location`, `is_active` | SELECT |
| `schools` | `id`, `campus_id`, `name`, `abbreviation`, `is_active` | SELECT |
| `programmes` | `id`, `school_id`, `name`, `duration_years`, `is_active` | SELECT |
| `courses` | `id`, `school_id`, `code`, `normalized_code`, `title`, `is_active` | SELECT |
| `course_aliases` | `course_id`, `alias` | SELECT (JOIN for alias search) |
| `instructors` | `id`, `name`, `description`, `is_active` | SELECT |
| `instructor_schools` | `instructor_id`, `school_id` | SELECT (JOIN for school filter) |
| `terms` | `id`, `season`, `year` | SELECT |
| `resource_types` | `id`, `name`, `description`, `is_active` | SELECT |
| `allowed_email_domains` | `domain`, `is_active` | SELECT (domain check) |

---

## Error handling

| Scenario | HTTP status | Body |
|---|---|---|
| Missing required query param | `422 Unprocessable Entity` | `{ "error": "campusId is required" }` |
| Invalid UUID format | `422` | `{ "error": "campusId must be a valid UUID" }` |
| `q` exceeds 60 chars | `422` | `{ "error": "query too long" }` |
| Email missing `@` | `422` | `{ "error": "invalid email" }` |
| DB unreachable | `503 Service Unavailable` | `{ "error": "service unavailable" }` |
| Unexpected error | `500 Internal Server Error` | `{ "error": "internal error" }` |

```go
// Error mapping (in handler):
switch {
case errors.Is(err, pkgerr.ErrValidation):
    httputil.WriteError(w, http.StatusUnprocessableEntity, err.Error())
case errors.Is(err, pkgerr.ErrNotFound):
    httputil.WriteError(w, http.StatusNotFound, "not found")
default:
    httputil.WriteError(w, http.StatusInternalServerError, "internal error")
}
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `services/identity-catalogue/internal/service/catalogue.go` | Business logic layer; this handler delegates all queries to it |
| `services/identity-catalogue/internal/model/catalogue.go` | `Campus`, `School`, `Programme`, `Course`, `Instructor`, `Term`, `ResourceType` structs |
| `services/identity-catalogue/internal/router/router.go` | Calls `h.Register(mux)` to wire all catalogue routes under `/identity/catalogue/` and `/identity/domains/` |
| `services/identity-catalogue/cmd/main.go` | Constructs `NewCatalogueHandler(svc)` and passes to router |
| `services/pkg/middleware/auth.go` | JWT validation middleware applied by the router before this handler |
| `services/pkg/httputil/response.go` | `WriteJSON` / `WriteError` helpers |
| `services/pkg/errors/errors.go` | Sentinel errors |
| `frontend/src/lib/api/identity.ts` | Frontend client that calls all these endpoints |
| `infra/kong/kong.yml` | Routes `/identity/*` to this service |

---

## Config / env vars

None consumed directly. The service's DB pool DSN comes from `DATABASE_URL` via
`services/pkg/config/config.go`. JWT secret is validated by the middleware before this
handler is reached.

---

## Test notes

- **Unit — `GET /catalogue/campuses`**: mock service returning two campus records;
  assert `200` and both IDs in the JSON `data` array.
- **Unit — `GET /catalogue/schools` missing campusId**: assert `422`.
- **Unit — `GET /catalogue/courses` with query**: mock service; assert `q` passed through.
- **Unit — `GET /catalogue/courses` q too long**: 61-char string; assert `422`.
- **Unit — `GET /domains/check` valid allowed email**: mock service returning `true`;
  assert `{ "allowed": true }`.
- **Unit — `GET /domains/check` bad email**: `noemail`; assert `422`.
- **Unit — service error → 503**: mock service returning an arbitrary DB error; assert `500`
  (or `503` depending on how DB errors are wrapped).
- **Integration**: run against local PostgreSQL with academic catalogue migration applied;
  `GET /catalogue/campuses` with valid JWT → 200, empty array (no seed data yet).
- Coverage target ≥ 60% (MNT2).
