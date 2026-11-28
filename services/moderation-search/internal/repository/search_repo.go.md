# `services/moderation-search/internal/repository/search_repo.go`

## Purpose
Encapsulates PostgreSQL search execution, search hydration, typeahead suggestions, and no-result query analytics (`SRCH1-9`, `ADM5`, `PER1`, `20261125000700`, `20261125000800`). Delegates text/code/trigram/boosted ranking to `app_private.search_resources` and prefix suggestions to `app_private.search_suggestions`, handles filter-only browsing when no query string is provided, hydrates matched resource cards in rank order, and records/aggregates `public.search_no_results`.

## Imports
- `context`
- `strings`
- `time`
- `unicode/utf8`
- `github.com/google/uuid`
- `github.com/nustverse/nustverse/services/pkg/db`

## Exports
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
```

Internal helpers:
```go
type rankedHit struct {
	ID    uuid.UUID
	Score float64
}

func hydrateSearchResults(ctx context.Context, q db.Querier, actorID uuid.UUID, hits []rankedHit) ([]SearchResultItem, error)
```

## Connections to Other Files
- Uses `db.Pool` (`WithReadTx`, `WithTx`, `MapPGError`, `db.Querier`) from `services/pkg/db/postgres.go`.
- Constructed in `services/moderation-search/cmd/server/main.go`.
- Consumed by `services/moderation-search/internal/service/search_service.go` (`SearchService`), which backs `services/moderation-search/internal/handler/search.go`.
- Reads documents synchronized by triggers defined in `supabase/migrations/20261125000700_create_search.sql` (`resources_search`, `courses_search`, `offerings_search`, `instructors_search`, `aliases_search`, `resource_tags_search`, `tags_search`, `resource_files_search`).

## Endpoints / Logic Owned
*(Repository layer — exposes no HTTP routes directly; implements all 4 `SearchRepository` operations.)*

- **Ranked Search & Filter-Only Browse (`Search`, `SRCH1-8`, `PER1`, `PER4`)**:
  - Normalizes `page := max(p.Page, 1)`. Runs inside `r.pool.WithReadTx` so hit selection, `HasMore` lookahead, and card hydration observe a single consistent snapshot.
  - **Keyword / Code / Alias / Trigram Mode (`strings.TrimSpace(p.Query) != ""`)**:
    - Calls `SELECT resource_id, score, helpful, published_at FROM app_private.search_resources($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)` (`20261125000700`) with exact parameter bindings:
      `$1=trimmedQuery`, `$2=p.ActorID`, `$3=p.SchoolID`, `$4=p.ProgrammeID`, `$5=p.CourseID`, `$6=p.InstructorID`, `$7=p.TypeID`, `$8=p.TermID`, `$9=p.Format`, `$10=p.SortBy`, `$11=page`.
    - SQL function handles:
      - `app_private.is_active_student(actor)` enforcement (`SRCH8`: published-only & active verified student required; returns empty set if inactive, though HTTP middleware already enforces active complete profile).
      - Course-code normalization (`CS 330` / `CS-330` -> `CS330`) before `websearch_to_tsquery('simple', ...)`.
      - Weighted GIN full-text matching (`A`: title + code + normalized_code, `B`: course title + instructor + course aliases, `C`: description + tags, `D`: first 20k chars of extracted file text).
      - Trigram `pg_trgm` fallback (`%`) on `title` and `course_title` when fewer than 5 FTS hits match and `length(raw) >= 2`.
      - Configurable-SQL ranking boosts: helpful votes (`least(total, 50) * 0.002`), recency (`+0.02` within 1 year), own programme (`+0.05`).
      - Combined filters (`school`, `programme`, `course`, `instructor`, `resource_type`, `term`, `detected_format`) and sorting (`relevance`, `newest`, `helpful`), paginated at `20` per page (`SRCH7`).
    - Probes `page + 1` (only when `len(hits) == 20`) via `SELECT EXISTS (SELECT 1 FROM app_private.search_resources($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11))` (`$11 = page + 1`) to populate `HasMore` accurately without an expensive full `COUNT(*)` across GIN/trigram candidates (`PER1`).
  - **Filter-Only Browse Mode (`strings.TrimSpace(p.Query) == ""`)**:
    - Because `websearch_to_tsquery('simple', '')` returns an empty query that matches zero rows in `app_private.search_resources`, executes a parameterized SQL query over `public.resources r` joined to `public.course_offerings o`, `public.courses c` with `r.status = 'published' AND app_private.is_active_student($1)` and optional predicates (`school_id`, `programme_courses` `EXISTS`, `course_id`, `instructor_id`, `resource_type_id`, `term_id`, `resource_files` `EXISTS` with `detected_format = $8 AND check_status = 'passed' AND storage_state = 'clean'`).
    - Orders by `newest` (`r.published_at DESC, r.id ASC`) or `helpful` (`helpful_count DESC, r.published_at DESC, r.id ASC`), using `LIMIT 21 OFFSET ((page - 1) * 20)` (`HasMore = len(rows) > 20`, truncating to `20` and setting `Score = 0`).
  - **Card Hydration (`hydrateSearchResults`)**:
    - Short-circuits to `[]SearchResultItem{}, nil` when `len(hits) == 0`.
    - Hydrates the `<= 20` matched `resource_id`s in a single query using `WITH ordered AS (SELECT * FROM unnest($1::uuid[], $2::double precision[]) WITH ORDINALITY AS o(id, score, ord))` joined to `public.resources r`, `public.course_offerings o`, `public.courses c`, `public.schools s`, `LEFT JOIN public.terms t`, `LEFT JOIN public.instructors i`, `public.resource_types rt`, `public.resource_revisions v` (`r.current_revision_id`), and `public.profile_directory pd` (`display_name`, `year_tag`).
    - Aggregates per-resource fields in the same query:
      - `file_formats`: `coalesce((SELECT array_agg(DISTINCT f.detected_format ORDER BY f.detected_format) FROM public.resource_files f WHERE f.revision_id = r.current_revision_id AND f.check_status = 'passed' AND f.storage_state = 'clean' AND f.detected_format IS NOT NULL), ARRAY[]::text[])`
      - `file_count` / `total_bytes`: `count(*)` / `coalesce(sum(f.byte_size), 0)` over `public.resource_files` (`check_status = 'passed' AND storage_state = 'clean'`)
      - `tags`: `coalesce((SELECT array_agg(tg.name ORDER BY tg.name) FROM public.resource_tags rtg JOIN public.tags tg ON tg.id = rtg.tag_id WHERE rtg.resource_id = r.id), ARRAY[]::text[])`
      - `helpful_count` (`public.helpful_votes`), `bookmark_count` (`public.bookmarks`), and `download_count` (`public.resource_downloads dl JOIN public.resource_files rf ON rf.id = dl.file_id JOIN public.resource_revisions rv ON rv.id = rf.revision_id WHERE rv.resource_id = r.id`)
      - Caller flags `is_bookmarked` and `has_voted_helpful` (`EXISTS` for `actorID`), ordered by `ord ASC`.
- **Typeahead Suggestions (`Suggest`, `SRCH7`, `20261125000800`)**:
  - Executes `SELECT kind, id::text, label FROM app_private.search_suggestions($1, $2)` inside `WithReadTx`, binding `$1 = strings.TrimSpace(query)` and `$2 = actorID` (matching SQL parameter order `(query_text text, actor uuid)`), returning up to 10 prefix matches across active `courses` (title, normalized code, aliases) and `instructors` when normalized length `>= 2`.
- **No-Result Query Logging & Analytics (`RecordNoResult`, `ListNoResultQueries`, `SRCH9`, `ADM5`)**:
  - `RecordNoResult`: trims `query`; if empty, returns `nil` without writing; validates `utf8.RuneCountInString(trimmed) <= 200` (matching `search_no_results` CHECK `length(btrim(query)) BETWEEN 1 AND 200`), and inside `WithTx` executes `INSERT INTO public.search_no_results (query) VALUES ($1)`.
  - `ListNoResultQueries`: inside `WithReadTx`, runs `SELECT count(DISTINCT btrim(query)) FROM public.search_no_results` for `total` alongside `SELECT btrim(query) AS query, count(*) AS hit_count, max(created_at) AS last_seen FROM public.search_no_results GROUP BY btrim(query) ORDER BY hit_count DESC, last_seen DESC LIMIT $1 OFFSET $2`.

## DB Tables & Columns Touched
- Reads `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`), `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `published_at`), `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`), `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`, `is_active`), `public.schools` (`id`, `abbreviation`), `public.programme_courses` (`programme_id`, `course_id`), `public.course_aliases` (`course_id`, `alias`), `public.terms` (`id`, `season`, `year`), `public.instructors` (`id`, `name`, `is_active`), `public.resource_types` (`id`, `name`), `public.resource_revisions` (`id`, `resource_id`, `content_kind`), `public.resource_files` (`id`, `revision_id`, `byte_size`, `storage_state`, `detected_format`, `check_status`, `extracted_text`), `public.resource_tags` (`resource_id`, `tag_id`), `public.tags` (`id`, `name`), `public.profile_directory` (`id`, `display_name`, `year_tag`), `public.helpful_votes` (`user_id`, `resource_id`), `public.bookmarks` (`user_id`, `resource_id`), `public.resource_downloads` (`id`, `file_id`).
- Reads/inserts `public.search_no_results` (`id`, `query`, `created_at`).
- Executes `app_private.search_resources(...)` (`20261125000700`) and `app_private.search_suggestions(text, uuid)` (`20261125000800`).

## Error Handling
- Maps PostgreSQL errors via `db.MapPGError(err)` (`23514` on invalid `search_no_results` length, `40001`/`40P01` retryable `503`, `500` on unexpected DB failures).
- Returns empty non-nil slices (`[]SearchResultItem{}`, `[]SearchSuggestion{}`, `[]NoResultQuerySummary{}`) and non-nil `FileFormats` / `Tags` (`[]string{}`) when zero rows match so JSON marshals `[]` instead of `null`.

## Config / Env Vars
- None directly; receives `*db.Pool` configured at startup in `services/moderation-search/cmd/server/main.go`.

## Test Notes
- Integration tests (`search_repo_test.go`) against disposable PostgreSQL 17.12 (`supabase/migrations/20261125000100`–`20261125001200`):
  - Searching `"cs330"`, `"CS-330"`, and `"CS 330"` returns the same published resource (`SRCH1`).
  - Alias match (`"DSA"` for `"Data Structures"`) ranks above body-text-only match (`SRCH2`, `SRCH3`).
  - Typo query (`"Algrithms"`) falls back to `pg_trgm` when fewer than 5 FTS hits exist (`SRCH4`).
  - Combined filters (`school_id`, `programme_id`, `course_id`, `format=pdf`, `term_id`) and empty-query filter browse both return accurate `HasMore` pagination at 20 items/page (`SRCH5`, `SRCH6`, `SRCH7`).
  - Draft, pending, hidden, and archived resources never appear in `Search` results, and inactive students receive empty results (`SRCH8`).
  - `Suggest` binds `($1=query, $2=actorID)` in SQL order, returns `course` and `instructor` suggestions for `"cs"` (`>= 2` chars), and returns `[]` for `"c"`.
  - `RecordNoResult` + `ListNoResultQueries` aggregates case-preserved trimmed counts accurately.
