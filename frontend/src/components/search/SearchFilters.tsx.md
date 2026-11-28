# `frontend/src/components/search/SearchFilters.tsx`

## Purpose
Combined academic catalogue and file-format filter sidebar/drawer component for the NustVerse search page (`SRCH5`, `SRCH6`, `CAT1-3`, `UPL2`). Renders cascading School -> Programme -> Course selectors alongside Instructor, Resource Type, Term, and canonical File Format controls, displaying active filter counts and resetting pagination cleanly whenever filters change.

**Architectural & Contradiction Reconciliation**:
- Fixes four contradictions from the earlier thin stub:
  1. **Canonical `FileFormat` values (`20261125000300`, `20261125000700`, `search.go`, `search_service.go`, `types.ts`)**: Replaces `"Image"` and `"Link"` checkboxes with single-value `format?: FileFormat` matching the backend `GET /api/v1/search?format=...` query parameter and PostgreSQL `resource_files.detected_format` CHECK constraint (`"pdf" | "docx" | "pptx" | "xlsx" | "jpg" | "png" | "zip"`). *(`app_private.search_resources` accepts one scalar `format_filter text`, not multi-value arrays, and does not expose a `link` `detected_format`.)*
  2. **Canonical query interface (`SearchQueryParams`)**: Replaces the undefined local `SearchFilters` interface with **`SearchQueryParams`** from `frontend/src/lib/api/types.ts` (`school_id`, `programme_id`, `course_id`, `instructor_id`, `type_id`, `term_id`, `format`, `sort`, `page`), matching `frontend/src/app/search/page.tsx` and `frontend/src/lib/api/client.ts`.
  3. **Cascading dependency clearing & page reset (`CAT1`, `CAT2`, `PER4`)**: Changing `school_id` clears dependent `programme_id`, `course_id`, and `instructor_id`; changing `programme_id` clears dependent `course_id`; changing **any** filter sets `page: 1` so users never remain stranded on an out-of-range page.
  4. **Disambiguates namesake instructors & `"Not sure"` / empty selections (`CAT3`, `academic-catalogue.md`)**: Renders `instructor.description` alongside `instructor.name` when present so namesake instructors remain distinguishable, and supports optional `catalog` prop hydration from `search/page.tsx` without duplicating API requests.

## Imports
- `"use client"` directive at top of file.
- `import { Filter, RotateCcw, X } from "lucide-react"`
- `import type { Course, FileFormat, Instructor, Programme, ResourceType, School, SearchQueryParams, Term } from "@/lib/api/types"`

## Exports
```tsx
export interface SearchFilterCatalog {
  schools: School[];
  programmes: Programme[];
  courses: Course[];
  instructors: Instructor[];
  terms: Term[];
  resourceTypes: ResourceType[];
}

export interface SearchFiltersProps {
  filters: SearchQueryParams;
  catalog: SearchFilterCatalog;
  isCatalogLoading?: boolean;
  onChange: (patch: Partial<SearchQueryParams>) => void;
  onReset: () => void;
}

export const FILE_FORMAT_OPTIONS: ReadonlyArray<{
  value: FileFormat;
  label: string;
}> = [
  { value: "pdf", label: "PDF (.pdf)" },
  { value: "docx", label: "Word (.docx)" },
  { value: "pptx", label: "PowerPoint (.pptx)" },
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "jpg", label: "JPEG Image (.jpg)" },
  { value: "png", label: "PNG Image (.png)" },
  { value: "zip", label: "ZIP Archive (.zip)" },
];

export function countActiveSearchFilters(filters: SearchQueryParams): number;

export function SearchFilters({
  filters,
  catalog,
  isCatalogLoading = false,
  onChange,
  onReset,
}: SearchFiltersProps): React.JSX.Element;
```

## Connections to Other Files
- Consumes `SearchQueryParams`, `FileFormat`, `School`, `Programme`, `Course`, `Instructor`, `Term`, and `ResourceType` from `frontend/src/lib/api/types.ts`.
- Embedded inside `frontend/src/app/search/page.tsx` (and reconciled with legacy `frontend/src/app/(app)/search/page.tsx`), which fetches catalogue options via `api.catalogue.*` (`frontend/src/lib/api/client.ts`) and synchronizes `filters` with Next.js URL search params.
- Filter fields correspond 1:1 to query params parsed by `services/moderation-search/internal/handler/search.go`, validated in `services/moderation-search/internal/service/search_service.go`, and executed in `app_private.search_resources(...)` (`supabase/migrations/20261125000700_create_search.sql`).

## Endpoints / Logic Owned
- **Filter Controls Rendered (`SRCH6`)**:
  1. **School (`school_id`)**: `<select>` over `catalog.schools` (`"${school.abbreviation} — ${school.name}"`). On change: emits `{ school_id: val || undefined, programme_id: undefined, course_id: undefined, instructor_id: undefined, page: 1 }`.
  2. **Programme (`programme_id`)**: `<select>` over `catalog.programmes` (filtered to selected `school_id` when set). On change: emits `{ programme_id: val || undefined, course_id: undefined, page: 1 }`.
  3. **Course (`course_id`)**: `<select>` over `catalog.courses` (`"${course.code} — ${course.title}"`, scoped by `school_id`/`programme_id` from parent). On change: emits `{ course_id: val || undefined, page: 1 }`.
  4. **Instructor (`instructor_id`)**: `<select>` over `catalog.instructors` (`instructor.description ? "${instructor.name} (${instructor.description})" : instructor.name`). On change: emits `{ instructor_id: val || undefined, page: 1 }`.
  5. **Resource Type (`type_id`)**: `<select>` over `catalog.resourceTypes` (`type.name`). On change: emits `{ type_id: val || undefined, page: 1 }`.
  6. **Term (`term_id`)**: `<select>` over `catalog.terms` (`"${term.season} ${term.year}"`). On change: emits `{ term_id: val || undefined, page: 1 }`.
  7. **File Format (`format`)**: radio pill list / `<select>` with `"Any format"` (`undefined`) + `FILE_FORMAT_OPTIONS` (`pdf`, `docx`, `pptx`, `xlsx`, `jpg`, `png`, `zip`). Clicking the already active pill or choosing `"Any format"` clears `format: undefined` and sets `page: 1`.
- **Active Filter Summary & Clear Actions**:
  - `countActiveSearchFilters(filters)` counts non-empty keys among `[school_id, programme_id, course_id, instructor_id, type_id, term_id, format]`.
  - Renders active count badge and `"Clear all"` button (`onClick={onReset}`, disabled when `activeCount === 0`).
  - Inactive/historical catalogue items are filtered out unless already selected in `filters` (so shared deep links remain inspectable).

## DB Tables & Columns Touched
- None directly (presentational filter controls); reflects columns used by `GET /api/v1/catalogue/*` and `app_private.search_resources`:
  - `public.schools` (`id`, `abbreviation`, `name`, `is_active`)
  - `public.programmes` (`id`, `school_id`, `name`, `is_active`)
  - `public.courses` (`id`, `school_id`, `code`, `title`, `is_active`) and `public.programme_courses` (`programme_id`, `course_id`)
  - `public.instructors` (`id`, `name`, `description`, `is_active`) and `public.instructor_schools` (`instructor_id`, `school_id`)
  - `public.resource_types` (`id`, `name`, `is_active`)
  - `public.terms` (`id`, `season`, `year`)
  - `public.resource_files` (`detected_format` in `('pdf','docx','pptx','xlsx','jpg','png','zip')`).

## Error Handling
- Prevents stale invalid cascade combinations by clearing child UUIDs (`programme_id`, `course_id`, `instructor_id`) synchronously when parent `school_id` changes, avoiding `0`-result dead-ends.
- Handles `isCatalogLoading` gracefully with disabled placeholder selects while preserving current URL filter values until options hydrate.
- Never sends unvalidated values directly; empty `<option value="">` maps cleanly to `undefined` (omitted from query string).

## Config / Env Vars
- None.

## Test Notes
- Component tests (`src/components/search/SearchFilters.test.tsx` via Vitest + `@testing-library/react`):
  - Renders all 7 filter controls (`School`, `Programme`, `Course`, `Instructor`, `Resource Type`, `Term`, `File Format`) with exact `FILE_FORMAT_OPTIONS` (`pdf`, `docx`, `pptx`, `xlsx`, `jpg`, `png`, `zip`) and omits `"Link"`/`"Image"`.
  - Selecting a new `school_id` calls `onChange` clearing `programme_id`, `course_id`, and `instructor_id` and setting `page: 1`.
  - Selecting a `format` pill calls `onChange({ format: "pdf", page: 1 })`; clicking the selected pill again clears `{ format: undefined, page: 1 }`.
  - Renders instructor `description` when provided to disambiguate namesake instructors.
  - Clicking `"Clear all"` invokes `onReset`.
