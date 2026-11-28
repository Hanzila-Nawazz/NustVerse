# `frontend/src/components/resource/ResourceCard.tsx`

## Purpose
Reusable interactive resource summary card rendered across published browse/search feeds (`/search`, `/dashboard`, `/courses/[courseId]`) (`RES1`, `RES4`, `RES5`, `CAT3`, `PROF6`, `SEC7`). Displays academic course/offering context, resource type badge, file formats and size summary, tags, uploader attribution with computed `year_tag`, engagement counts, and optimistic Bookmark and Helpful-vote toggles, while exporting shared term formatting helpers used by resource detail views.

**Architectural & Contradiction Reconciliation**:
- **Fixes 5 contradictions from the earlier thin stub and legacy `types/api.ts`**:
  1. **Canonical DTO (`SearchResultItem` in `frontend/src/lib/api/types.ts`, NOT legacy `Resource`)**: `GET /api/v1/search` returns flat `SearchResultItem` objects (`course_code`, `course_title`, `school_abbreviation`, `term_season`, `term_year`, `instructor_name`, `resource_type_name`, `content_kind`, `file_formats`, `file_count`, `total_bytes`, `tags`, `uploader_id`, `uploader_name`, `uploader_year_tag`, `helpful_count`, `bookmark_count`, `download_count`, `is_bookmarked`, `has_voted_helpful`, `published_at`). Supports optional `status?: ResourceStatus` when `showState={true}` is passed.
  2. **Reconciles caller props (`dashboard/page.tsx`, `(app)/courses/[courseId]/page.tsx`)**: Adds `compact?: boolean` (used by `frontend/src/app/dashboard/page.tsx`), `onBookmarkChange?: (resourceId: string, bookmarked: boolean, bookmarkCount: number) => void` (used by `dashboard/page.tsx` and `courses/[courseId]/page.tsx` to keep bookmark widgets synchronized), and `onHelpfulChange?: (resourceId: string, hasVoted: boolean, helpfulCount: number) => void`.
  3. **Exports `formatTermLabel` (`frontend/src/app/resources/[id]/page.tsx`)**: `resources/[id]/page.tsx` directly imports `{ formatTermLabel } from "@/components/resource/ResourceCard"` to render `"Fall 2026"` or `"Not sure"` (`CAT3`).
  4. **Canonical API client (`frontend/src/lib/api/client.ts`)**: Bookmark and helpful-vote toggles call `api.resources.addBookmark` / `removeBookmark` and `api.resources.addHelpfulVote` / `removeHelpfulVote` (not deprecated `frontend/src/lib/api/resource.ts`).
  5. **Privacy & `"Not sure"` compliance (`CAT3`, `SEC7`)**: Displays `"Not sure"` whenever `term_season`/`term_year` or `instructor_name` is missing (`NULL` in `public.course_offerings`), links uploader name + `uploader_year_tag` to `/users/${resource.uploader_id}`, and never exposes uploader email.

## Imports
- `"use client"` directive at top of file.
- `import { useEffect, useState, type MouseEvent } from "react"`
- `import Link from "next/link"`
- `import { Bookmark, Calendar, Download, FileText, Globe, ThumbsUp, User } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { FileFormat, ResourceStatus, SearchResultItem, TermSeason } from "@/lib/api/types"`

## Exports
```tsx
export interface ResourceCardProps {
  resource: SearchResultItem & { status?: ResourceStatus };
  showCourse?: boolean; // default true (false on /courses/[courseId])
  showState?: boolean;  // default false (shows status badge when resource.status is set)
  compact?: boolean;    // default false (condenses description & tag pills on /dashboard)
  onBookmarkChange?: (
    resourceId: string,
    bookmarked: boolean,
    bookmarkCount: number
  ) => void;
  onHelpfulChange?: (
    resourceId: string,
    hasVoted: boolean,
    helpfulCount: number
  ) => void;
  onActionError?: (message: string) => void;
  className?: string;
}

export function formatTermLabel(
  season?: TermSeason | string,
  year?: number
): string;

export function formatCompactBytes(bytes: number): string;

export function ResourceCard({
  resource,
  showCourse = true,
  showState = false,
  compact = false,
  onBookmarkChange,
  onHelpfulChange,
  onActionError,
  className,
}: ResourceCardProps): React.JSX.Element;
```

Internal helpers:
```ts
function statusBadgeMeta(status: ResourceStatus): { label: string; className: string };
function formatSummaryLabel(resource: SearchResultItem): string;
```

## Connections to Other Files
- Imports `api` and `ApiError` from `frontend/src/lib/api/client.ts`.
- Imports `FileFormat`, `ResourceStatus`, `SearchResultItem`, `TermSeason` from `frontend/src/lib/api/types.ts`.
- Embedded by:
  - `frontend/src/app/search/page.tsx` (`<ResourceCard />`)
  - `frontend/src/app/(app)/search/page.tsx` (`<ResourceCard />`)
  - `frontend/src/app/dashboard/page.tsx` (`<ResourceCard compact onBookmarkChange={...} />`)
  - `frontend/src/app/(app)/courses/[courseId]/page.tsx` (`<ResourceCard showCourse={false} onBookmarkChange={...} onHelpfulChange={...} />`)
- Export `formatTermLabel` imported by `frontend/src/app/resources/[id]/page.tsx`.
- Navigates to:
  - `/resources/${resource.id}` (`frontend/src/app/resources/[id]/page.tsx`)
  - `/search?course_id=${resource.course_id}` (`frontend/src/app/search/page.tsx`)
  - `/users/${resource.uploader_id}` (`frontend/src/app/users/[id]/page.tsx`)
  - `/search?q=${encodeURIComponent(tag)}` (tag pills)
- Styled using design-system tokens in `frontend/tailwind.config.ts` (`rounded-card`, `brand-primary`, `brand-secondary`, `brand-accent`, `brand-surface`, `brand-text`).

## Endpoints / Logic Owned
- **Pure Formatting Helpers**:
  - `formatTermLabel(season, year)`:
    - Returns `"${season} ${year}"` when both exist, `season` or `String(year)` if only one exists, or `"Not sure"` when both are absent (`CAT3`).
  - `formatCompactBytes(bytes)`:
    - Formats `<= 0` -> `"0 B"`, `< 1024` -> `"${bytes} B"`, `< 1024*1024` -> `"${(bytes/1024).toFixed(1)} KB"`, else `"${(bytes/(1024*1024)).toFixed(1)} MB"`.
  - `formatSummaryLabel(resource)`:
    - If `resource.content_kind === "link"`, returns `"External link"`.
    - Otherwise formats `"${resource.file_count} file(s) · ${resource.file_formats.map(f => f.toUpperCase()).join(", ")} · ${formatCompactBytes(resource.total_bytes)}"`.
- **Card Rendering (`RES1`, `CAT3`, `PROF6`)**:
  - Header row: clickable `<Link href={`/resources/${resource.id}`}>` title (`text-brand-primary hover:text-brand-secondary`), `resource_type_name` pill, content format/size pill (`FileText` or `Globe`), and optional status badge when `showState && resource.status`.
  - Course & offering row:
    - When `showCourse`: `<Link href={`/search?course_id=${resource.course_id}`}>` displaying `${resource.course_code} — ${resource.course_title}` + `(${resource.school_abbreviation})`.
    - Displays `formatTermLabel(resource.term_season, resource.term_year)` and `resource.instructor_name ?? "Not sure"`.
  - Description & tags (condensed in `compact` mode: hides description snippet and caps visible tag pills to 3 with `+N` overflow badge; non-compact shows 2-line clamped description and up to 5 tag pills linking to `/search?q=<tag>`).
  - Footer row:
    - Uploader attribution: `<Link href={`/users/${resource.uploader_id}`}>` with `resource.uploader_name` + optional `resource.uploader_year_tag` badge + formatted `published_at` date.
    - Engagement stats & optimistic actions:
      - `Download` read-only counter (`resource.download_count`).
      - Helpful toggle `<button type="button" aria-pressed={hasVoted} disabled={pendingHelpful}>` showing `ThumbsUp` + `helpfulCount`.
      - Bookmark toggle `<button type="button" aria-pressed={isBookmarked} disabled={pendingBookmark}>` showing `Bookmark` + `bookmarkCount`.
- **Optimistic Mutations (`RES4`, `RES5`)**:
  - Synchronizes local optimistic state via `useEffect` whenever `resource.is_bookmarked`, `resource.bookmark_count`, `resource.has_voted_helpful`, or `resource.helpful_count` updates from parent refetch.
  - `handleToggleBookmark(e: MouseEvent)`:
    - Prevents double-submit via `pendingBookmark`; updates `isBookmarked` (`!prev`) and `bookmarkCount` (`prev + (next ? 1 : -1)`).
    - Calls `next ? api.resources.addBookmark(resource.id) : api.resources.removeBookmark(resource.id)` (`PUT` / `DELETE /api/v1/resources/{id}/bookmark`).
    - Invokes `onBookmarkChange?.(resource.id, next, nextCount)` on success; rolls back and reports error on failure.
  - `handleToggleHelpful(e: MouseEvent)`:
    - Prevents double-submit via `pendingHelpful`; updates `hasVoted` (`!prev`) and `helpfulCount` optimistically.
    - Calls `next ? api.resources.addHelpfulVote(resource.id) : api.resources.removeHelpfulVote(resource.id)` (`PUT` / `DELETE /api/v1/resources/{id}/helpful`).
    - Reconciles authoritative `res.has_voted_helpful` and `res.helpful_count` from the API response and calls `onHelpfulChange?.(resource.id, res.has_voted_helpful, res.helpful_count)`; rolls back on failure.

## DB Tables & Volumes Touched
- None directly from browser; bookmark and vote buttons call Kong-fronted `services/resource` endpoints backed by `public.bookmarks`, `public.helpful_votes`, and `public.resources` (`status = 'published'`).

## Error Handling
- Concurrent rapid clicks are ignored while `pendingBookmark` / `pendingHelpful` is `true`.
- Failed `addBookmark` / `removeBookmark` / `addHelpfulVote` / `removeHelpfulVote` reverts optimistic UI state (`isBookmarked`, `bookmarkCount`, `hasVoted`, `helpfulCount`) to pre-click values and surfaces a concise message via `onActionError` (or an inline ephemeral error text on the card footer for `429 rate_limited` / `404 not_found` / `403`).
- Handles missing optional fields (`description`, `term_season`, `term_year`, `instructor_name`, `uploader_year_tag`, empty `tags`) gracefully without throwing runtime errors.

## Config / Env Vars
- None directly (calls `frontend/src/lib/api/client.ts` which reads `NEXT_PUBLIC_API_URL`).

## Test Notes
- Component tests (`src/components/resource/ResourceCard.test.tsx` via Vitest + `@testing-library/react` with mocked `api.resources`):
  - `formatTermLabel("Fall", 2026)` returns `"Fall 2026"`; `formatTermLabel(undefined, undefined)` returns `"Not sure"`.
  - Renders `title` link to `/resources/${id}`, uploader link to `/users/${uploader_id}`, `uploader_year_tag`, `file_formats`, and `"Not sure"` when `term_season` and `instructor_name` are omitted.
  - `showCourse={false}` hides course code/title line while preserving term and instructor metadata; `compact={true}` hides description snippet and limits visible tags.
  - Clicking Bookmark optimistically toggles `aria-pressed`, invokes `api.resources.addBookmark`, calls `onBookmarkChange`, and rolls back when `addBookmark` rejects with `ApiError(500)`.
  - Clicking Helpful invokes `api.resources.addHelpfulVote` / `removeHelpfulVote` and reconciles server-returned `helpful_count`.
