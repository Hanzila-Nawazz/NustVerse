# `services/moderation-search/internal/service/search.go`

## Purpose
Business validation, authorization enforcement, query/filter normalization, empty-query filter-browse dispatching, optional no-result query logging, and prefix typeahead short-circuiting for NustVerse academic search (`SRCH1-9`, `ADM5`, `PER1`, `PER4`, `SEC6`). Sits between `handler/search.go` and `repository/search_repo.go`.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `search_service.go` (`blueprint/CHECKLIST.md`, `cmd/server/main.go.md`, `handler/search.go.md`)**: In the canonical `blueprint/CHECKLIST.md` layout, this domain logic lives in `services/moderation-search/internal/service/search_service.go` (`SearchService`, `SearchInput`, `NewSearchService`). If `service/search.go` is retained instead of `search_service.go` (or as the module entrypoint), it **must** implement the exact `handler.SearchServicer` contract below; do NOT declare duplicate `SearchService` / `SearchInput` structs in both files within the same Go `package service`.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Canonical `handler.SearchServicer` signatures (`handler/search.go.md`, `search_repo.go.md`)**: Replaces `(actorID uuid.UUID, req model.SearchRequest) ([]*model.SearchResult, int, error)` and `Suggestions(...) ([]*model.Suggestion, error)` with `Search(ctx, middleware.Actor, SearchInput) (repository.SearchResultPage, error)`, `Suggest(ctx, middleware.Actor, query string) ([]repository.SearchSuggestion, error)`, and `ListNoResultQueries(ctx, middleware.Actor, limit, offset int) ([]repository.NoResultQuerySummary, int64, error)`.
  2. **Supports filter-only browsing (empty `Query` allowed)**: Unlike the earlier `model/search.go` stub (`validate:"required,min=1"`), `Query` may be empty when browsing by filters (`course_id`, `school_id`, `format`, etc.), mapping default `"relevance"` sort to `"newest"` when `Query == ""` (`search_service.go.md`, `search_repo.go.md`).
  3. **Preserves SQL course-code normalization instead of corrupting multi-word queries (`20261125000700_create_search.sql`)**: Earlier stub claimed Go *"strips spaces/hyphens, uppercase"* on the query. Doing that globally in Go would turn `"CS 330 final exam"` into `"CS330FINALEXAM"` and break both FTS and trigram fallback (`q.raw`). PostgreSQL `app_private.search_resources` already normalizes embedded course-code tokens via `regexp_replace(btrim(left(query_text, 200)), U&'\\m([A-Za-z]{2,})[ -]+([0-9]{2,})\\M', '\1\2', 'g')` while keeping separate keywords and raw trigram text intact; Go therefore ONLY trims surrounding whitespace and validates `<= 200` UTF-8 runes.
  4. **Canonical filter/pagination bounds (`format`, lookahead `has_more`, max `page <= 500`)**: Uses `Format` (`"pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"`, NOT `FileType`), hard-caps page size at `20` (`SRCH7` / SQL `LIMIT 20`), omits `total` on search (`PER1`), and caps `Page <= 500` (`PER4`).
  5. **No-result logging via `SearchRepository.RecordNoResult` & `SEARCH_LOG_NO_RESULTS` (NOT `auditRepo.LogNoResult` or `platform_settings`)**: `public.platform_settings` (`20261125000200`) has no search-logging column, and `audit_log` is reserved for moderation/admin actions (`PROJECT_CONTEXT.md`). Zero-result unfiltered page-1 keyword searches are logged best-effort to `public.search_no_results` via `s.repo.RecordNoResult` when `s.logNoResults` (`SEARCH_LOG_NO_RESULTS`) is enabled (`SRCH9`, `ADM5`).
  6. **Active complete-profile enforcement (`AUTH4`, `PROF1`, `SRCH8`)**: Requires `actor.IsActiveStudent()` (verified email, non-suspended, complete programme + admission year) on `Search` and `Suggest`, and `actor.IsActiveStudent() && actor.HasRole("administrator")` on `ListNoResultQueries`.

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
	Format       *string // "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"
	SortBy       string  // "relevance" | "newest" | "helpful"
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
*(Implements `handler.SearchServicer` in `services/moderation-search/internal/handler/search.go`.)*

Internal helpers:
```go
func normalizeSearchFormat(raw *string) (*string, error)
func normalizeSearchSort(raw string, hasQuery bool) (string, error)
func hasSearchFilters(in SearchInput) bool
```

## Connections to Other Files
- Implements `handler.SearchServicer` consumed by `services/moderation-search/internal/handler/search.go` (`Search`, `Suggest`, `ListNoResultQueries`).
- Consumes `repository.SearchRepository` and DTOs (`SearchParams`, `SearchResultPage`, `SearchResultItem`, `SearchSuggestion`, `NoResultQuerySummary`) from `services/moderation-search/internal/repository/search_repo.go` (reconciling legacy `repository/search.go` and `model/search.go`).
- Uses `middleware.Actor` (`IsActiveStudent`, `HasRole`) from `services/pkg/middleware/auth.go`.
- Uses `*db.AppError` from `services/pkg/db/postgres.go`.
- Constructed in `services/moderation-search/cmd/server/main.go` (receiving `cfg.Search.LogNoResults` / `SEARCH_LOG_NO_RESULTS`).

## Endpoints / Logic Owned
*(Service layer — owns no HTTP routes directly; backs `GET /api/v1/search`, `GET /api/v1/search/suggestions`, and `GET /api/v1/admin/no-result-queries`.)*

- **`Search` (`SRCH1-9`, `PER1`, `PER4`)**:
  - Verifies `actor.IsActiveStudent()` (`403 forbidden` if unverified, incomplete profile, or suspended; guests cannot browse resources).
  - Trims `in.Query`; if `utf8.RuneCountInString(trimmed) > 200`, returns `422 validation_error` (`"Search query must not exceed 200 characters"`), matching `public.search_no_results` CHECK constraint.
  - Validates `in.Format` via `normalizeSearchFormat` (trims/lowercases; empty string -> `nil`; must be in `{"pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"}`, else `422 validation_error`).
  - Validates `in.SortBy` via `normalizeSearchSort` (empty defaults to `"relevance"`; must be in `{"relevance", "newest", "helpful"}`, else `422 validation_error`; if `trimmed == ""` and sort is `"relevance"`, switches to `"newest"` for deterministic filter-only browsing).
  - Normalizes `in.Page`: `< 1` -> `1`; `> 500` -> `422 validation_error` (`"Page number exceeds maximum search depth"`).
  - Delegates to `s.repo.Search(ctx, repository.SearchParams{ActorID: actor.UserID, Query: trimmed, ..., Page: page})`, which enforces fixed `20` items/page (`SRCH8`) and computes lookahead `HasMore`.
  - **Best-Effort No-Result Logging (`SRCH9`, `ADM5`)**: when `s.logNoResults && trimmed != "" && utf8.RuneCountInString(trimmed) >= 2 && page == 1 && !hasSearchFilters(in) && len(res.Items) == 0`, invokes `s.repo.RecordNoResult(ctx, trimmed)`.
- **`Suggest` (`SRCH7`)**:
  - Verifies `actor.IsActiveStudent()` (`403 forbidden` otherwise).
  - Trims `query`; rejects `> 200` runes (`422 validation_error`).
  - Short-circuits when `utf8.RuneCountInString(trimmed) < 2`, returning `[]repository.SearchSuggestion{}, nil` without hitting PostgreSQL (`SRCH7`).
  - Calls `s.repo.Suggest(ctx, actor.UserID, trimmed)` (`app_private.search_suggestions`, limit 10 across active `courses`, `course_aliases`, and `instructors`), guaranteeing a non-nil slice.
- **`ListNoResultQueries` (`ADM5`, `SRCH9`)**:
  - Verifies `actor.IsActiveStudent() && actor.HasRole("administrator")` (`403 forbidden` otherwise).
  - Clamps `limit` to `[1, 100]` (default `20`) and `offset >= 0`.
  - Calls `s.repo.ListNoResultQueries(ctx, limit, offset)`.

## DB Tables & Columns Touched
Delegates all SQL execution to `repository.SearchRepository`:
- Executes `app_private.search_resources(query_text, actor, ...)` (`20261125000700`) and `app_private.search_suggestions(query_text, actor)` (`20261125000800`).
- Reads `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`), `public.resources`, `public.course_offerings`, `public.courses` (`code`, `normalized_code`, `title`, `school_id`), `public.course_aliases`, `public.schools`, `public.programme_courses`, `public.instructors`, `public.terms`, `public.resource_types`, `public.resource_revisions`, `public.resource_files` (`detected_format`, `byte_size`, `check_status`, `storage_state`), `public.resource_tags`, `public.tags`, `public.profile_directory`, `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`.
- Inserts/aggregates `public.search_no_results` (`id`, `query`, `created_at`).

## Error Handling
- Validation failures (`Query > 200` runes, invalid `Format`, invalid `SortBy`, `Page > 500`) return `*db.AppError` (`422 validation_error`) before issuing SQL queries.
- Incomplete/unverified/suspended actors or non-admin calls to `ListNoResultQueries` return `403 forbidden`.
- Errors from `s.repo.RecordNoResult` are logged via `s.logger.Warn` (`"failed to record no-result search query"`) and never fail the caller's `200 OK` empty search response.

## Config / Env Vars
- `SEARCH_LOG_NO_RESULTS` (boolean, default `true`) — parsed in `services/moderation-search/cmd/server/main.go` and injected via `logNoResults` into `NewSearchService`.

## Test Notes
- Pure unit tests (`search_test.go`) with mock `SearchRepository`:
  - Rejects `!actor.IsActiveStudent()` with `403` on `Search` and `Suggest`, and rejects non-admin actors with `403` on `ListNoResultQueries`.
  - Preserves `"CS 330 final"` multi-word spacing when forwarding `SearchParams.Query` to `repo.Search` (does NOT strip all spaces/hyphens in Go).
  - Allows empty `Query` for filter-only browsing and normalizes `"relevance"` sort to `"newest"`.
  - Rejects `Format = "exe"`, `SortBy = "popular"`, `Page = 501`, and `len(Query) > 200` runes with `422`.
  - Short-circuits `Suggest("c")` to `[]` without invoking `repo.Suggest`; invokes `repo.Suggest` for `"cs"`.
  - Logs `RecordNoResult` only on unfiltered page-1 keyword searches with zero results when `logNoResults == true`, and ignores `RecordNoResult` errors.
