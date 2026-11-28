# `services/moderation-search/internal/service/search_service.go`

## Purpose
Implements search query validation, file-format and sort-mode normalization, empty-query filter-browse dispatching, deep-pagination depth protection, optional no-result query logging, 2-character typeahead short-circuiting, nil-slice normalization, and administrator no-result analytics (`SRCH1-9`, `ADM5`, `PER1`, `PER4`, `20261125000700`, `20261125000800`). Sits between `services/moderation-search/internal/handler/search.go` and `services/moderation-search/internal/repository/search_repo.go`.

## Imports
- `context`
- `log/slog`
- `net/http`
- `strings`
- `unicode/utf8`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/moderation-search/internal/repository`
- `github.com/nustverse/nustverse/services/pkg/db`
- `github.com/nustverse/nustverse/services/pkg/middleware`

## Exports
```go
package service

type SearchInput struct {
	Query        string
	SchoolID     *uuid.UUID
	ProgrammeID  *uuid.UUID
	CourseID     *uuid.UUID
	InstructorID *uuid.UUID
	TypeID       *uuid.UUID
	TermID       *uuid.UUID
	Format       *string
	SortBy       string
	Page         int
}

type SearchService struct {
	repo         repository.SearchRepository
	logNoResults bool
	logger       *slog.Logger
}

func NewSearchService(repo repository.SearchRepository, logNoResults bool, logger *slog.Logger) *SearchService

func (s *SearchService) Search(ctx context.Context, actor middleware.Actor, in SearchInput) (repository.SearchResultPage, error)
func (s *SearchService) Suggest(ctx context.Context, actor middleware.Actor, query string) ([]repository.SearchSuggestion, error)
func (s *SearchService) ListNoResultQueries(ctx context.Context, actor middleware.Actor, limit, offset int) ([]repository.NoResultQuerySummary, int64, error)
```

Internal helpers (and shared package-local `clampLimitOffset` from `services/moderation-search/internal/service/notification_service.go`):
```go
func normalizeSearchFormat(raw *string) (*string, error)
func normalizeSearchSort(raw string, hasQuery bool) (string, error)
func hasSearchFilters(in SearchInput, normalizedFormat *string) bool
func clampLimitOffset(limit, offset int) (int, int)
```

## Connections to Other Files
- Consumes `repository.SearchRepository` and DTOs (`SearchParams`, `SearchResultPage`, `SearchResultItem`, `SearchSuggestion`, `NoResultQuerySummary`) from `services/moderation-search/internal/repository/search_repo.go`.
- Uses `middleware.Actor` (`IsActiveStudent()`, `HasRole("administrator")`) from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Shares package-local `requireActiveStudent` and `clampLimitOffset` with `services/moderation-search/internal/service/notification_service.go`.
- Consumed by `services/moderation-search/internal/handler/search.go` (via `handler.SearchServicer`).
- Constructed in `services/moderation-search/cmd/server/main.go` with `logNoResults` sourced from `SEARCH_LOG_NO_RESULTS`.

## Endpoints / Logic Owned
*(Service layer — exposes no HTTP routes directly; backs `GET /api/v1/search`, `GET /api/v1/search/suggestions`, and `GET /api/v1/admin/no-result-queries` in `services/moderation-search/internal/router/router.go`.)*

- **Published Resource Search & Filter Browse (`Search`, `SRCH1-9`, `PER1`, `PER4`)**:
  - **Active Student Guard**: calls `requireActiveStudent(actor)` (`403 forbidden` if unverified, suspended, or pre-onboarding; guests cannot search).
  - **Query Validation**: trims `in.Query`; rejects `utf8.RuneCountInString(trimmed) > 200` with `*db.AppError` (`422 validation_error`, `"Search query must not exceed 200 characters"`), matching `public.search_no_results` CHECK length. Empty `trimmed == ""` is permitted for filter-only browsing.
  - **Format Normalization (`normalizeSearchFormat`)**: trims and lowercases `*in.Format`; empty string normalizes to `nil`; non-empty values must match `{"pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"}` (`UPL2`, `SRCH6`, matching `public.resource_files.detected_format` CHECK constraint; `422 validation_error` otherwise).
  - **Sort Normalization (`normalizeSearchSort`)**: trims and lowercases `in.SortBy`; empty string defaults to `"relevance"`; requires one of `{"relevance", "newest", "helpful"}` (`SRCH6`; `422 validation_error` otherwise). When `trimmed == ""` and sort is `"relevance"`, maps sort to `"newest"` so filter-only browsing uses deterministic recency ordering (`search_repo.go`).
  - **Pagination Guard**: defaults `in.Page < 1` to `1`; rejects `in.Page > 500` with `422 validation_error` (`"Page number exceeds maximum search depth"`) to bound deep `OFFSET` scans (`PER1`, `PER4`).
  - **Execution & Normalization**: executes `s.repo.Search(ctx, params)` and normalizes `nil` `result.Items` to `[]repository.SearchResultItem{}`.
  - **Optional No-Result Query Logging (`SRCH9`, `ADM5`)**: when `s.logNoResults` is `true`, `trimmed != ""`, `utf8.RuneCountInString(trimmed) >= 2`, `page == 1`, `!hasSearchFilters(in, format)`, and `len(result.Items) == 0`, calls `s.repo.RecordNoResult(ctx, trimmed)`. Filter-narrowed queries and `page > 1` are excluded so admin analytics capture genuine catalogue/content gaps.
- **Typeahead Suggestions (`Suggest`, `SRCH7`)**:
  - Verifies `requireActiveStudent(actor)` (`403 forbidden` otherwise).
  - Trims `query`; rejects `> 200` UTF-8 runes with `422 validation_error`.
  - Short-circuits when `utf8.RuneCountInString(trimmed) < 2` (`SRCH7`: suggestions activate after 2 chars), returning `[]repository.SearchSuggestion{}, nil` without hitting PostgreSQL.
  - Calls `s.repo.Suggest(ctx, actor.UserID, trimmed)` and normalizes `nil` slice to `[]repository.SearchSuggestion{}`.
- **No-Result Search Analytics (`ListNoResultQueries`, `ADM5`)**:
  - Verifies `actor.IsActiveStudent() && actor.HasRole("administrator")` (`403 forbidden` otherwise).
  - Calls `clampLimitOffset(limit, offset)` (`limit` `[1, 100]`, default `20`; `offset >= 0`).
  - Calls `s.repo.ListNoResultQueries(ctx, limit, offset)` and normalizes `nil` slice to `[]repository.NoResultQuerySummary{}`.

## DB Tables & Columns Touched
- Delegates all SQL queries and `app_private.*` invocations to `SearchRepository` (`services/moderation-search/internal/repository/search_repo.go`):
  - `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`)
  - `public.search_no_results` (`id`, `query`, `created_at`)
  - `public.resources`, `public.course_offerings`, `public.courses`, `public.schools`, `public.programme_courses`, `public.course_aliases`, `public.instructors`, `public.terms`, `public.resource_types`, `public.resource_revisions`, `public.resource_files` (`detected_format`, `byte_size`, `check_status`, `storage_state`), `public.resource_tags`, `public.tags`, `public.profile_directory`, `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`
  - SQL functions: `app_private.search_resources(...)`, `app_private.search_suggestions(text, uuid)`, `app_private.is_active_student(uuid)`.

## Error Handling
- Inactive/unverified/suspended/incomplete `Actor` returns `403 forbidden` (`requireActiveStudent`); non-admin callers on `ListNoResultQueries` return `403 forbidden`.
- Oversized query (`> 200` runes), unsupported `format`, invalid `sort`, or `page > 500` return `*db.AppError` (`422 validation_error`) before issuing database queries.
- Best-effort `RecordNoResult` failures log `s.logger.Warn("failed to record no-result search query", "error", err)` and never fail the user's `200 OK` empty search response (`REL1`).
- Repository errors (`503 service_unavailable`, `500 internal_error`) pass through unchanged.

## Config / Env Vars
- Receives `logNoResults bool` injected from `services/moderation-search/cmd/server/main.go` (sourced from `SEARCH_LOG_NO_RESULTS`, default `true`).

## Test Notes
- Pure unit tests (`search_service_test.go`) with mock `SearchRepository`:
  - Inactive/incomplete `Actor` receives `403` on `Search` and `Suggest`; non-admin moderator or student receives `403` on `ListNoResultQueries`.
  - `Suggest` with `""` or `"a"` returns `[]SearchSuggestion{}` without calling `repo.Suggest`; `"cs"` invokes `repo.Suggest`; `201`-char query returns `422`.
  - `Search` normalizes `"PDF "` -> `"pdf"`, rejects `Format = "exe"` and `SortBy = "random"` (`422`), maps empty query + `"relevance"` to `"newest"`, treats `Format: &""` as no active filter, and rejects `Page = 501` (`422`).
  - `RecordNoResult` is called on page-1 unfiltered zero-hit keyword search (`len >= 2`) when `logNoResults == true`, skipped when filters are active or `page > 1` or `logNoResults == false`, and a `RecordNoResult` error still returns `200 OK` empty page.
