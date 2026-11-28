# `services/moderation-search/internal/handler/search.go`

## Purpose
Exposes HTTP JSON handlers for full-text/trigram academic resource search, filter-only browsing, prefix typeahead suggestions, and administrator no-result search query analytics (`SRCH1-9`, `ADM5`, `PER1`, `PER4`). Extracts the authenticated `Actor`, parses and validates query parameters, delegates business logic to `service.SearchService`, and returns standardized `httputil` JSON envelopes.

**Architectural & Contradiction Reconciliation**:
- Updates the earlier thin stub to match `services/moderation-search/internal/service/search_service.go`, `services/moderation-search/internal/repository/search_repo.go`, `frontend/src/lib/api/client.ts`, and `frontend/src/app/search/page.tsx`:
  - Canonical paths use the `/api/v1` prefix: `GET /api/v1/search`, `GET /api/v1/search/suggestions`, and `GET /api/v1/admin/no-result-queries` (`ADM5`).
  - Query param is `format` (`pdf|docx|pptx|xlsx|jpg|png|zip`), NOT `file_type`.
  - Keyword `q` is **optional** on `GET /api/v1/search` to support filter-only browsing (e.g., browsing all published notes for a `course_id`), overriding the earlier `validate:"required,min=1"` draft on `model/search.go`.
  - Pagination uses fixed `20` items per page (`SRCH7`, `SRCH8`) with lookahead `pagination.has_more` (`total` omitted on search to avoid costly GIN/trigram count queries per `PER1`).

## Imports
- `context`
- `net/http`
- `strconv`
- `strings`
- `github.com/nustverse/nustverse/services/moderation-search/internal/repository`
- `github.com/nustverse/nustverse/services/moderation-search/internal/service`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/httputil`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exported Structs, Interfaces & Functions
```go
package handler

type SearchServicer interface {
	Search(ctx context.Context, actor middleware.Actor, in service.SearchInput) (repository.SearchResultPage, error)
	Suggest(ctx context.Context, actor middleware.Actor, query string) ([]repository.SearchSuggestion, error)
	ListNoResultQueries(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.NoResultQuerySummary, int64, error)
}

type SuggestionsResponse struct {
	Items []repository.SearchSuggestion `json:"items"`
}

type SearchHandler struct {
	svc SearchServicer
}

func NewSearchHandler(svc SearchServicer) *SearchHandler
func (h *SearchHandler) Search(w http.ResponseWriter, r *http.Request)
func (h *SearchHandler) Suggest(w http.ResponseWriter, r *http.Request)
func (h *SearchHandler) ListNoResultQueries(w http.ResponseWriter, r *http.Request)
```

Internal helpers:
```go
func parseOptionalPageQuery(r *http.Request) (int, error)
func parseOptionalTrimmedQuery(r *http.Request, name string) *string
```

## Connections to Other Files
- Mounted in `services/moderation-search/internal/router/router.go` (fronted by Kong routes in `infra/kong/kong.yml`):
  - `GET /api/v1/search` and `GET /api/v1/search/suggestions`: mounted under `Authenticate` + `RequireCompleteProfile` + `DefaultIPPolicy` / search rate limit (`60 req/min/IP` per `SEC4`).
  - `GET /api/v1/admin/no-result-queries`: mounted under `Authenticate` + `RequireCompleteProfile` + `RequireRole("administrator")`.
- Constructed in `services/moderation-search/cmd/server/main.go`, receiving `*service.SearchService`.
- Delegates to `services/moderation-search/internal/service/search_service.go` (`SearchInput`, `Search`, `Suggest`, `ListNoResultQueries`) and returns DTOs defined in `services/moderation-search/internal/repository/search_repo.go`.
- Uses `actorOrUnauthorized` (package-local helper in `services/moderation-search/internal/handler/moderation.go`) and `middleware.Actor` (`services/pkg/middleware/auth.go`).
- Uses `httputil` helpers (`ParseOptionalUUIDQuery`, `ParsePagination`, `WriteJSON`, `WriteAppError`, `ListResponse`, `PageMeta`) from `services/pkg/httputil/response.go`.
- Consumed by `frontend/src/lib/api/client.ts` (`api.search.searchResources`, `api.search.suggest`, `api.admin.listNoResultQueries`) and `frontend/src/app/search/page.tsx`.

## Endpoints / Logic Owned
- **`GET /api/v1/search` (`Search`, `SRCH1-9`, `PER1`, `PER4`)**:
  - Extracts `Actor` via `actorOrUnauthorized` (`401` if missing).
  - Parses optional query parameters:
    - `q`: string (`strings.TrimSpace(query.Get("q"))`; empty allowed for filter-only browse; max `200` runes validated in `SearchService`).
    - `school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`: parsed via `httputil.ParseOptionalUUIDQuery` (`400 validation_error` on malformed UUID).
    - `format`: `parseOptionalTrimmedQuery(r, "format")` (service validates `pdf|docx|pptx|xlsx|jpg|png|zip`).
    - `sort`: `strings.TrimSpace(query.Get("sort"))` (service validates `relevance|newest|helpful`, defaulting to `relevance`).
    - `page`: `parseOptionalPageQuery(r)` (defaults to `1` when absent/empty; returns `400 validation_error` on non-integer or `<= 0` strings; service caps `<= 500`).
  - Calls `h.svc.Search(r.Context(), actor, in)`.
  - Normalizes `nil` `result.Items` to `[]repository.SearchResultItem{}` and writes `200 OK` with `httputil.ListResponse[repository.SearchResultItem]`:
    ```json
    {
      "items": [ { "id": "...", "title": "...", "course_code": "CS 330", "score": 0.91, "..." : "..." } ],
      "pagination": { "page": 1, "per_page": 20, "has_more": true }
    }
    ```
- **`GET /api/v1/search/suggestions` (`Suggest`, `SRCH7`)**:
  - Extracts `Actor` via `actorOrUnauthorized`.
  - Reads `q := r.URL.Query().Get("q")` (trimmed & length-checked in `SearchService`; `< 2` chars short-circuits to `[]`).
  - Calls `h.svc.Suggest(r.Context(), actor, q)`, normalizes `nil` slice to `[]repository.SearchSuggestion{}`, and writes `200 OK` with `SuggestionsResponse`:
    ```json
    {
      "items": [
        { "kind": "course", "id": "uuid", "label": "CS 330 Operating Systems" },
        { "kind": "instructor", "id": "uuid", "label": "Dr. ..." }
      ]
    }
    ```
- **`GET /api/v1/admin/no-result-queries` (`ListNoResultQueries`, `ADM5`, `SRCH9`)**:
  - Extracts `Actor` via `actorOrUnauthorized`.
  - Parses pagination via `httputil.ParsePagination(r, 20, 100)`.
  - Calls `h.svc.ListNoResultQueries(r.Context(), actor, perPage, offset)`, normalizes `nil` slice to `[]repository.NoResultQuerySummary{}`, computes `HasMore: int64(offset)+int64(len(items)) < total`, and writes `200 OK` with `httputil.ListResponse[repository.NoResultQuerySummary]` including `pagination.total`.

## Data / DB Tables & Functions Touched
- None directly; delegates through `SearchService` -> `SearchRepo` to:
  - SQL functions `app_private.search_resources(...)` and `app_private.search_suggestions(...)`.
  - Tables/views `public.resource_search_documents`, `public.search_no_results`, `public.resources`, `public.course_offerings`, `public.courses`, `public.schools`, `public.programme_courses`, `public.terms`, `public.instructors`, `public.resource_types`, `public.resource_revisions`, `public.resource_files`, `public.resource_tags`, `public.tags`, `public.profile_directory`, `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`.

## Error Handling
- Missing `Actor` returns `401 unauthorized` via `actorOrUnauthorized`.
- Invalid UUID filter params (`school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`), invalid `page` (`?page=abc` or `?page=0`), or invalid pagination on admin no-result queries return `400 validation_error` via `httputil.WriteAppError`.
- Service validation errors (`422 validation_error` for `q > 200` runes, invalid `format`, invalid `sort`, `page > 500`) and authorization errors (`403 forbidden` for incomplete/suspended profile or non-admin on `/api/v1/admin/no-result-queries`) propagate through `httputil.WriteAppError`.
- Internal/DB errors (`500`/`503`) mask raw SQL details (`SEC6`).

## Config / Env
- None directly (`SEARCH_LOG_NO_RESULTS` is injected into `SearchService` in `services/moderation-search/cmd/server/main.go`).

## Test Notes
- Handler unit tests (`search_test.go`) with mock `SearchServicer` and `httptest`:
  - `Search` returns `401` when `Actor` is absent, `400` on `?course_id=not-a-uuid` or `?page=abc`, allows empty `q` for filter-only browse, forwards parsed UUID/format/sort/page fields accurately, and serializes empty results as `{"items": [], "pagination": {"page": 1, "per_page": 20, "has_more": false}}`.
  - `Suggest` returns `200` with `{"items": []}` when service returns `nil` or empty slice for `< 2` chars, and propagates `422` when `q > 200` chars.
  - `ListNoResultQueries` returns `200` with `pagination.total` and `has_more`, and propagates `403 forbidden` for non-admin actors.
