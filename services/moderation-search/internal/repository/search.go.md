# `services/moderation-search/internal/repository/search.go`

## Purpose
PostgreSQL data-access repository for academic resource search, filter-only browsing, prefix typeahead suggestions, and zero-result query analytics (`SRCH1-9`, `ADM5`, `PER1`, `PER4`, `SEC7`, `20261125000700`, `20261125000800`). Executes weighted full-text search and `pg_trgm` fallback via `app_private.search_resources`, prefix suggestions via `app_private.search_suggestions`, parameterized filter-only browsing when no query text is supplied, single-query card hydration in rank order, and `public.search_no_results` logging/aggregation.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `services/moderation-search/internal/repository/search_repo.go`**: In the canonical `blueprint/CHECKLIST.md` and `services/moderation-search/cmd/server/main.go` layout, this repository lives in `services/moderation-search/internal/repository/search_repo.go` (`SearchRepo`, `SearchRepository`, `SearchParams`, `SearchResultItem`, `SearchResultPage`, `SearchSuggestion`, `NoResultQuerySummary`). Retaining both `repository/search.go` and `repository/search_repo.go` in Go `package repository` would cause duplicate type/constructor declarations; **recommended resolution**: keep `search_repo.go` as the single implementation (or keep `search.go` strictly synchronized with this exact contract if `search.go` is chosen as the filename).
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Exact SQL function signatures (`20261125000700`, `20261125000800`)**:
     - `app_private.search_resources(query_text text, actor uuid, school_filter uuid, programme_filter uuid, course_filter uuid, instructor_filter uuid, type_filter uuid, term_filter uuid, format_filter text, sort_by text, page_number integer)` takes `query_text` as `$1` and `actor` as `$2` (NOT `actorID` first), returning `TABLE(resource_id uuid, score double precision, helpful bigint, published_at timestamptz)`.
     - `app_private.search_suggestions(query_text text, actor uuid)` takes `query_text` as `$1` and `actor` as `$2`, returning `TABLE(kind text, id uuid, label text)`.
  2. **Canonical `SearchRepository` interface & DTOs (`search_repo.go.md`, `service/search.go.md`, `handler/search.go.md`)**: Replaces `(actorID uuid.UUID, req model.SearchRequest) ([]*model.SearchResult, int, error)`, `Suggestions(...) ([]*model.Suggestion, error)`, and `LogNoResult(ctx, query, actorID)` with `Search(ctx, SearchParams) (SearchResultPage, error)`, `Suggest(ctx, actorID, query) ([]SearchSuggestion, error)`, `RecordNoResult(ctx, query) error`, and `ListNoResultQueries(ctx, limit, offset) ([]NoResultQuerySummary, int64, error)`.
  3. **Filter-only browse mode when `Query == ""`**: Because `websearch_to_tsquery('simple', '')` produces an empty `tsquery` matching zero rows in `app_private.search_resources`, `Search` branches to a parameterized browse query over `public.resources` when `strings.TrimSpace(p.Query) == ""`.
  4. **Exact `public.search_no_results` & `public.platform_settings` schemas**: `public.search_no_results` (`20261125000700`) has columns `(id uuid, query text, created_at timestamptz)` with **no** `actor_id` column, and `public.platform_settings` (`20261125000200`) has **no** search-logging flag (logging is toggled by `SEARCH_LOG_NO_RESULTS` in `SearchService`).
  5. **Lookahead `HasMore` instead of `COUNT(*)` (`PER1`)**: `SearchResultPage` omits `total` and determines `HasMore` via a page `p.Page + 1` existence probe (or `LIMIT 21` in browse mode) to avoid expensive GIN/trigram total counts at 20k+ resources.
  6. **Uses `*db.Pool` (`services/pkg/db/postgres.go`)**: Executes inside `WithReadTx` / `WithTx` and translates PostgreSQL errors via `db.MapPGError` rather than raw `pgxpool` or `pkg/errors`.

## Imports
- `context`
- `strings`
- `time`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
*(Canonical declarations shared with / defined in `services/moderation-search/internal/repository/search_repo.go` — do not duplicate both files in `package repository`.)*

```go
package repository

type SearchParams struct {
	ActorID      uuid.UUID
	Query        string
	SchoolID     *uuid.UUID
	ProgrammeID  *uuid.UUID
	CourseID     *uuid.UUID
	InstructorID *uuid.UUID
	TypeID       *uuid.UUID
	TermID       *uuid.UUID
	Format       *string // "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"
	SortBy       string  // "relevance" | "newest" | "helpful"
	Page         int     // 1-based; SQL hard-limits 20 per page
}

type SearchResultItem struct {
	ID               uuid.UUID  `json:"id"`
	Title            string     `json:"title"`
	Description      *string    `json:"description,omitempty"`
	CourseID         uuid.UUID  `json:"course_id"`
	CourseCode       string     `json:"course_code"`
	CourseTitle      string     `json:"course_title"`
	SchoolID         uuid.UUID  `json:"school_id"`
	SchoolAbbr       string     `json:"school_abbreviation"`
	TermID           *uuid.UUID `json:"term_id,omitempty"`
	TermSeason       *string    `json:"term_season,omitempty"`
	TermYear         *int16     `json:"term_year,omitempty"`
	InstructorID     *uuid.UUID `json:"instructor_id,omitempty"`
	InstructorName   *string    `json:"instructor_name,omitempty"`
	ResourceTypeID   uuid.UUID  `json:"resource_type_id"`
	ResourceTypeName string     `json:"resource_type_name"`
	ContentKind      string     `json:"content_kind"`
	FileFormats      []string   `json:"file_formats"`
	FileCount        int        `json:"file_count"`
	TotalBytes       int64      `json:"total_bytes"`
	Tags             []string   `json:"tags"`
	UploaderID       uuid.UUID  `json:"uploader_id"`
	UploaderName     string     `json:"uploader_name"`
	UploaderYearTag  *string    `json:"uploader_year_tag,omitempty"`
	HelpfulCount     int64      `json:"helpful_count"`
	BookmarkCount    int64      `json:"bookmark_count"`
	DownloadCount    int64      `json:"download_count"`
	IsBookmarked     bool       `json:"is_bookmarked"`
	HasVotedHelpful  bool       `json:"has_voted_helpful"`
	Score            float64    `json:"score"`
	PublishedAt      time.Time  `json:"published_at"`
}

type SearchResultPage struct {
	Items   []SearchResultItem
	Page    int
	PerPage int
	HasMore bool
}

type SearchSuggestion struct {
	Kind  string `json:"kind"` // "course" | "instructor"
	ID    string `json:"id"`
	Label string `json:"label"`
}

type NoResultQuerySummary struct {
	Query    string    `json:"query"`
	HitCount int64     `json:"hit_count"`
	LastSeen time.Time `json:"last_seen"`
}

type SearchRepository interface {
	Search(ctx context.Context, p SearchParams) (SearchResultPage, error)
	Suggest(ctx context.Context, actorID uuid.UUID, query string) ([]SearchSuggestion, error)
	RecordNoResult(ctx context.Context, query string) error
	ListNoResultQueries(ctx context.Context, limit, offset int) ([]NoResultQuerySummary, int64, error)
}

type SearchRepo struct {
	pool *db.Pool
}

func NewSearchRepo(pool *db.Pool) *SearchRepo
func (r *SearchRepo) Search(ctx context.Context, p SearchParams) (SearchResultPage, error)
func (r *SearchRepo) Suggest(ctx context.Context, actorID uuid.UUID, query string) ([]SearchSuggestion, error)
func (r *SearchRepo) RecordNoResult(ctx context.Context, query string) error
func (r *SearchRepo) ListNoResultQueries(ctx context.Context, limit, offset int) ([]NoResultQuerySummary, int64, error)
```

Internal helpers:
```go
func (r *SearchRepo) hydrateResults(ctx context.Context, tx pgx.Tx, actorID uuid.UUID, ids []uuid.UUID, scores []float64) ([]SearchResultItem, error)
func (r *SearchRepo) browseFiltered(ctx context.Context, tx pgx.Tx, p SearchParams) (SearchResultPage, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithReadTx`, `WithTx`, `MapPGError`) from `services/pkg/db/postgres.go`.
- Canonical twin / target of consolidation: `services/moderation-search/internal/repository/search_repo.go`.
- Consumed by `services/moderation-search/internal/service/search.go` / `services/moderation-search/internal/service/search_service.go` (`SearchService`), which backs `services/moderation-search/internal/handler/search.go`.
- Constructed in `services/moderation-search/cmd/server/main.go` (and `services/moderation-search/cmd/main.go`).
- Relies on triggers and functions created in `supabase/migrations/20261125000700_create_search.sql` and `supabase/migrations/20261125000800_complete_workflow_helpers.sql`.

## Endpoints / Logic Owned
*(Repository layer — owns no HTTP routes directly; executes parameterized PostgreSQL queries.)*
- **`Search` (`SRCH1-8`, `PER1`, `PER4`)**:
  - Executes inside `r.pool.WithReadTx`.
  - **Keyword / Code / Alias / Trigram Mode (`strings.TrimSpace(p.Query) != ""`)**:
    1. Calls:
       ```sql
       SELECT resource_id, score, helpful, published_at
       FROM app_private.search_resources($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ```
       passing `(p.Query, p.ActorID, p.SchoolID, p.ProgrammeID, p.CourseID, p.InstructorID, p.TypeID, p.TermID, p.Format, p.SortBy, p.Page)`.
    2. `app_private.search_resources` enforces `r.status = 'published'` and `app_private.is_active_student(actor)`, normalizes course codes (`CS 330` / `CS-330` -> `CS330`) inside `websearch_to_tsquery('simple', ...)`, searches `public.resource_search_documents` weighted A/B/C/D vectors via GIN, falls back to `pg_trgm` (`%`) on `title`/`course_title` when `< 5` FTS hits match and `length(raw) >= 2`, applies boosts (`+0.002 * least(helpful, 50)`, `+0.02` within 1 year, `+0.05` caller's programme), and limits to `20` rows/page (`SRCH8`).
    3. When `len(hits) == 20`, runs `SELECT EXISTS (SELECT 1 FROM app_private.search_resources($1, $2, ..., $11))` with `p.Page + 1` to compute `HasMore` accurately without `COUNT(*)`.
  - **Filter-Only Browse Mode (`strings.TrimSpace(p.Query) == ""`)**:
    - Queries `public.resources r` joined to `public.course_offerings o`, `public.courses c`, `public.resource_types rt` where `r.status = 'published' AND app_private.is_active_student($1)` and optional filter predicates (`school_id`, `programme_courses`, `course_id`, `instructor_id`, `resource_type_id`, `term_id`, `resource_files.detected_format`), sorted by `newest` or `helpful`, with `LIMIT 21 OFFSET ((p.Page - 1) * 20)` (`HasMore = len > 20`).
  - **Card Hydration (`hydrateResults`)**:
    - Single query over `unnest($1::uuid[], $2::double precision[]) WITH ORDINALITY AS o(id, score, ord)` joining `resources`, `course_offerings`, `courses`, `schools`, `terms`, `instructors`, `resource_types`, `resource_revisions`, `profile_directory` (`display_name`, `year_tag`), and aggregated `tags`, `resource_files` (`check_status = 'passed' AND storage_state = 'clean'`), `helpful_votes`, `bookmarks`, `resource_downloads`, plus caller `is_bookmarked` / `has_voted_helpful`, ordered by `o.ord ASC`.
- **`Suggest` (`SRCH9`, `20261125000800`)**:
  - Inside `r.pool.WithReadTx`, executes:
    ```sql
    SELECT kind, id::text, label
    FROM app_private.search_suggestions($1, $2)
    ```
    returning up to 10 active `course` (title, `normalized_code`, `course_aliases`) and `instructor` prefix matches (`[]SearchSuggestion{}` when empty).
- **`RecordNoResult` & `ListNoResultQueries` (`SRCH9`, `ADM5`)**:
  - `RecordNoResult`: inside `r.pool.WithTx`, inserts `INSERT INTO public.search_no_results (query) VALUES ($1)` (trimmed `1..200` chars).
  - `ListNoResultQueries`: inside `r.pool.WithReadTx`, aggregates `SELECT btrim(query) AS query, count(*) AS hit_count, max(created_at) AS last_seen FROM public.search_no_results GROUP BY btrim(query) ORDER BY hit_count DESC, last_seen DESC LIMIT $1 OFFSET $2` alongside total distinct query count.

## DB Tables & Columns Touched
- `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`)
- `public.search_no_results` (`id`, `query`, `created_at`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `published_at`)
- `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`)
- `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`)
- `public.course_aliases` (`course_id`, `alias`)
- `public.schools` (`id`, `abbreviation`)
- `public.programme_courses` (`programme_id`, `course_id`)
- `public.terms` (`id`, `season`, `year`)
- `public.instructors` (`id`, `name`, `is_active`)
- `public.resource_types` (`id`, `name`)
- `public.resource_revisions` (`id`, `content_kind`)
- `public.resource_files` (`revision_id`, `detected_format`, `byte_size`, `check_status`, `storage_state`)
- `public.resource_tags` (`resource_id`, `tag_id`) and `public.tags` (`id`, `name`)
- `public.profile_directory` (`id`, `display_name`, `year_tag`) — never selects `auth.users.email` (`SEC7`)
- `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads` (`resource_id` / `file_id`, `user_id`)
- SQL functions: `app_private.search_resources(...)`, `app_private.search_suggestions(...)`, `app_private.is_active_student(uuid)`.

## Error Handling
- Translates all PostgreSQL errors via `db.MapPGError(err)` (`23514` if `search_no_results` check fails, `40001`/`40P01` retryable `503`, `500` masked for unexpected DB errors; `SEC6`).
- Initializes `Items: []SearchResultItem{}` and `[]SearchSuggestion{}` (plus non-nil `FileFormats: []string{}` and `Tags: []string{}`) so JSON marshals `[]` instead of `null`.

## Config / Env Vars
- None directly; uses `*db.Pool` configured via `DATABASE_URL` and `DB_STATEMENT_TIMEOUT` (default `5s` to protect `<= 1.5s` p95 search SLO `PER1`) in `services/moderation-search/cmd/server/main.go`.

## Test Notes
- Integration tests against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - Searching `"cs330"`, `"CS-330"`, and `"CS 330"` returns the same published resource (`SRCH1`).
  - Alias match (`"DSA"`) and trigram typo fallback (`"Algrithms"`, `< 5` FTS hits) return ranked results (`SRCH2-4`).
  - Empty `Query` filter browse and combined filters (`school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`, `format`) paginate at 20 items/page with accurate `HasMore` (`SRCH6-8`).
  - Non-published resources (`draft`, `pending_review`, `hidden`, `archived`) and inactive/unverified actors yield zero search results.
  - `RecordNoResult` persists trimmed query without `actor_id` and `ListNoResultQueries` aggregates counts accurately (`ADM5`).
