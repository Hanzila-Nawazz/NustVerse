# `services/moderation-search/internal/model/search.go`

## Purpose
Defines canonical Go domain models, filter/sort/format enumerations, JSON wire DTOs, and pure validation helpers for academic resource search, filter-only browsing, prefix typeahead suggestions, and zero-result search analytics (`SRCH1-9`, `ADM5`, `PER1`, `PER4`, `20261125000700`, `20261125000800`).

**Architectural & Contradiction Reconciliation**:
- **Canonical DTO placement (`services/moderation-search/internal/repository/search_repo.go`, `services/moderation-search/internal/service/search_service.go`, `services/moderation-search/internal/handler/search.go`)**:
  - In `services/moderation-search/cmd/server/main.go.md` and `blueprint/CHECKLIST.md`, these structs live directly in `repository` (`SearchParams`, `SearchResultItem`, `SearchResultPage`, `SearchSuggestion`, `NoResultQuerySummary`) and `service` (`SearchInput`).
  - If `services/moderation-search/internal/model/search.go` is retained as a shared `package model` file (imported by handlers/services/repositories or type-aliased cleanly), its structs, JSON tags, and constants **must** match the exact PostgreSQL schema and canonical HTTP contracts below rather than the earlier thin stub.
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Optional `Query` (`q`) for filter-only browsing (`handler/search.go.md`, `search_service.go.md`)**: Removes `validate:"required,min=1"` on `Query`. Empty `q` is valid when browsing by `course_id`, `school_id`, `programme_id`, `instructor_id`, `type_id`, `term_id`, or `format` (with default `"relevance"` normalizing to `"newest"`).
  2. **Canonical `Format` field (`format`, NOT `file_type`) & valid format enum (`20261125000300`, `20261125000700`)**: Replaces `FileType` (which erroneously listed `"link"`) with `Format *string` (`json:"format,omitempty"`) matching `public.resource_files.detected_format` (`"pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"`). `"link"` is a `content_kind` on `public.resource_revisions`, not a `detected_format`.
  3. **Canonical `SearchResultItem` & `SearchResultPage` (`search_repo.go.md`, `frontend/src/lib/api/types.ts.md`, `PER1`)**: Replaces thin `SearchResult` (`Rank`, `CourseName`, `Snippet`, `FileTypes`) with exact hydrated fields (`ID`, `CourseID`, `CourseCode`, `CourseTitle`, `SchoolID`, `SchoolAbbr`, `TermID`, `TermSeason`, `TermYear`, `InstructorID`, `InstructorName`, `ResourceTypeID`, `ResourceTypeName`, `ContentKind`, `FileFormats`, `FileCount`, `TotalBytes`, `Tags`, `UploaderID`, `UploaderName`, `UploaderYearTag`, `HelpfulCount`, `BookmarkCount`, `DownloadCount`, `IsBookmarked`, `HasVotedHelpful`, `Score`, `PublishedAt`) and lookahead `SearchResultPage` (`Items`, `Page`, `PerPage: 20`, `HasMore`, omitting `total` to avoid expensive GIN/trigram `COUNT(*)` queries). Note: `app_private.search_resources` returns `(resource_id, score, helpful, published_at)` with no `Snippet` column.
  4. **Canonical `SearchSuggestion` (`20261125000800`)**: Replaces `Suggestion { Text, Score }` with `SearchSuggestion { Kind, ID, Label }` matching `app_private.search_suggestions(query_text, actor)` (`TABLE(kind text, id uuid, label text)` where `kind` is `"course" | "instructor"`).
  5. **Adds `NoResultQuerySummary` (`ADM5`, `SRCH9`, `20261125000700`)**: Models aggregated `public.search_no_results` (`id`, `query`, `created_at` — no `actor_id` column) rows for `GET /api/v1/admin/no-result-queries`.
  6. **Preserves SQL course-code normalization (`20261125000700`)**: Go only trims whitespace and validates rune length `<= 200`; `app_private.search_resources` normalizes embedded course codes (`CS 330` / `CS-330` -> `CS330`) inside `websearch_to_tsquery('simple', ...)` while preserving raw trigram text.

## Imports
- `strings`
- `time`
- `unicode/utf8`
- `github.com/google/uuid`

## Exports
```go
package model

const (
	MaxSearchQueryRunes       = 200 // matches public.search_no_results CHECK & left(query_text, 200)
	MinSuggestionQueryRunes   = 2   // SRCH7: suggestions after 2 chars
	SearchPageSize            = 20  // SRCH7 / SQL LIMIT 20
	MaxSearchPage             = 500 // PER4 bounded pagination depth
)

type SearchSort string

const (
	SortRelevance SearchSort = "relevance"
	SortNewest    SearchSort = "newest"
	SortHelpful   SearchSort = "helpful"
)

type FileFormat string

const (
	FormatPDF  FileFormat = "pdf"
	FormatDOCX FileFormat = "docx"
	FormatPPTX FileFormat = "pptx"
	FormatXLSX FileFormat = "xlsx"
	FormatJPG  FileFormat = "jpg"
	FormatPNG  FileFormat = "png"
	FormatZIP  FileFormat = "zip"
)

type SearchRequest struct {
	Query        string     `json:"q,omitempty"`
	SchoolID     *uuid.UUID `json:"school_id,omitempty"`
	ProgrammeID  *uuid.UUID `json:"programme_id,omitempty"`
	CourseID     *uuid.UUID `json:"course_id,omitempty"`
	InstructorID *uuid.UUID `json:"instructor_id,omitempty"`
	TypeID       *uuid.UUID `json:"type_id,omitempty"`
	TermID       *uuid.UUID `json:"term_id,omitempty"`
	Format       *string    `json:"format,omitempty"` // "pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"
	Sort         string     `json:"sort,omitempty"`   // "relevance" | "newest" | "helpful"
	Page         int        `json:"page,omitempty"`   // 1-based, capped <= 500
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
	ContentKind      string     `json:"content_kind"` // "files" | "link"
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
	Items   []SearchResultItem `json:"items"`
	Page    int                `json:"page"`
	PerPage int                `json:"per_page"`
	HasMore bool               `json:"has_more"`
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

func IsValidSearchSort(raw string) (SearchSort, bool)
func IsValidFileFormat(raw string) (FileFormat, bool)
func NormalizeSearchQuery(raw string) (string, bool)
```

## Connections to Other Files
- Aligns 1:1 with DTOs in `services/moderation-search/internal/repository/search_repo.go` (and `repository/search.go`) and `services/moderation-search/internal/service/search_service.go` (and `service/search.go`).
- Serialized by `services/moderation-search/internal/handler/search.go` via `httputil.ListResponse` (`services/pkg/httputil/response.go`).
- Mirrors TypeScript contracts (`SearchQueryParams`, `SearchResultItem`, `SearchSuggestion`, `NoResultQuerySummary`, `FileFormat`, `SearchSort`) in `frontend/src/lib/api/types.ts` and `frontend/src/lib/api/search.ts`.
- Follows the same `package model` pattern as `services/moderation-search/internal/model/moderation.go`.

## Endpoints / Logic Owned
*(Pure model/value-object file — owns no HTTP routes or SQL queries directly.)*
- **`IsValidSearchSort(raw string)`**:
  - Trims and lowercases `raw`; empty defaults to `SortRelevance`, otherwise checks membership in `{"relevance", "newest", "helpful"}`.
- **`IsValidFileFormat(raw string)`**:
  - Trims and lowercases `raw`; checks membership in `{"pdf", "docx", "pptx", "xlsx", "jpg", "png", "zip"}` matching `public.resource_files.detected_format`.
- **`NormalizeSearchQuery(raw string)`**:
  - Trims surrounding whitespace (`strings.TrimSpace(raw)`) without collapsing internal spacing or stripping hyphens (preserving multi-word FTS and trigram fallback while SQL `app_private.search_resources` normalizes course codes), and returns `(trimmed, utf8.RuneCountInString(trimmed) <= MaxSearchQueryRunes)`.
- **JSON Array Safety**:
  - Repositories/handlers initialize `FileFormats`, `Tags`, and `Items` to non-nil empty slices (`[]string{}`, `[]SearchResultItem{}`) so JSON marshals `[]` instead of `null`.

## DB Tables & Columns Touched
None directly (pure Go structs). Maps 1:1 to columns and functions in `supabase/migrations/20261125000100_create_academic_catalogue.sql`, `20261125000300_create_resource_uploads.sql`, `20261125000700_create_search.sql`, and `20261125000800_complete_workflow_helpers.sql`:
- `app_private.search_resources(...)` -> `resource_id`, `score`, `helpful`, `published_at`
- `app_private.search_suggestions(...)` -> `kind`, `id`, `label`
- `public.resource_search_documents` (`resource_id`, `title`, `course_title`, `document`)
- `public.search_no_results` (`id`, `query`, `created_at`)
- `public.resources` (`id`, `uploader_id`, `offering_id`, `resource_type_id`, `title`, `description`, `status`, `current_revision_id`, `published_at`)
- `public.course_offerings` (`id`, `course_id`, `term_id`, `instructor_id`), `public.courses` (`id`, `school_id`, `code`, `normalized_code`, `title`), `public.schools` (`id`, `abbreviation`), `public.terms` (`id`, `season`, `year`), `public.instructors` (`id`, `name`)
- `public.resource_types` (`id`, `name`), `public.resource_revisions` (`id`, `content_kind`), `public.resource_files` (`revision_id`, `detected_format`, `byte_size`), `public.tags` (`name`), `public.profile_directory` (`id`, `display_name`, `year_tag`)
- `public.helpful_votes`, `public.bookmarks`, `public.resource_downloads`

## Error Handling
- Pure helpers return boolean validity flags without allocating errors so `SearchService` can map invalid inputs to `*db.AppError` (`422 validation_error`, e.g., query `> 200` runes, invalid `format`, invalid `sort`, `page > 500`).

## Config / Env Vars
- None (pure domain models).

## Test Notes
- Unit tests (`search_test.go`):
  - `NormalizeSearchQuery("  CS 330 mid   ")` preserves `"CS 330 mid"` (does not strip internal spaces) and returns `false` when rune count is `201`.
  - `IsValidFileFormat` accepts `"PDF"` (normalized `"pdf"`), `"docx"`, `"zip"`, and rejects `"link"` and `"exe"`.
  - `IsValidSearchSort` maps `""` to `SortRelevance`, accepts `"newest"` / `"helpful"`, and rejects `"downloads"`.
  - JSON serialization of `SearchResultItem` uses exact wire keys (`school_abbreviation`, `resource_type_name`, `file_formats`, `has_voted_helpful`, `uploader_year_tag`) matching `frontend/src/lib/api/types.ts`.
