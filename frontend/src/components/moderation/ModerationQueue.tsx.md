# `frontend/src/components/moderation/ModerationQueue.tsx`

## Purpose
Reusable, accessible moderation queue table component displaying pending academic resource uploads (and escalated queues for administrators) in oldest-first order (`MOD1`, `MOD2`, `MOD4`, `MOD7`, `CHK4`, `CHK7`, `PER4`, `SEC7`). Surfaces course/offering details, uploader academic year tag, duplicate warnings, self-upload indicators, and 72-hour escalation countdowns without ever rendering direct file download links to quarantine storage.

**Architectural & Contradiction Reconciliation**:
- Fixes four contradictions from the earlier thin stub:
  1. **Canonical DTO & pagination types (`frontend/src/lib/api/types.ts`, `moderation_repo.go`)**: Replaces deprecated `QueueItem` (`frontend/src/lib/types/api.ts`) with **`ModerationQueueItem`** and replaces total-only `total: number` pagination assumptions with `PageMeta` (`page`, `per_page`, `total?: number`, `has_more`) from `ListResponse<ModerationQueueItem>`, while keeping `total` optional when present.
  2. **Adds missing domain indicators (`MOD4`, `MOD7`, `CHK4`)**: Renders `is_own_upload` badge (`"Own upload — cannot self-approve"`), `duplicate_count` warning badge (`CHK4` potential duplicate candidates), and `is_escalated` (`> 72h`) state alongside urgent countdown styling (`< 12h` critical red, `< 24h` amber warning).
  3. **Quarantine safety & privacy (`CHK7`, `SEC7`)**: Displays only safe queue metadata (`content_kind`, `file_count`, `resource_type_name`, `uploader_name`, `uploader_year_tag`) — never file download links or uploader email addresses.
  4. **Offering `"Not sure"` support (`CAT3`, `20261125000100`)**: Handles optional `term_season`/`term_year` and `instructor_name` gracefully by displaying `"Not sure"` when `undefined`/`null`.

## Imports
- `"use client"` directive at top of file.
- `import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Clock, FileText, Link2, Loader2, ShieldAlert, UserCheck } from "lucide-react"`
- `import type { ModerationQueueItem, PageMeta } from "@/lib/api/types"`

## Exports
```tsx
export interface ModerationQueueProps {
  items: ModerationQueueItem[];
  pagination: PageMeta;
  selectedResourceId?: string | null;
  loading?: boolean;
  isAdmin?: boolean;
  onPageChange: (page: number) => void;
  onSelectItem: (resourceId: string) => void;
}

export interface EscalationBadgeState {
  label: string;
  tone: "normal" | "warning" | "urgent" | "escalated";
}

export function formatEscalationDeadline(
  escalationAt: string,
  isEscalated: boolean,
  now?: Date
): EscalationBadgeState;

export function formatOfferingSummary(item: Pick<
  ModerationQueueItem,
  "course_code" | "course_title" | "term_season" | "term_year" | "instructor_name"
>): string;

export function ModerationQueue({
  items,
  pagination,
  selectedResourceId = null,
  loading = false,
  isAdmin = false,
  onPageChange,
  onSelectItem,
}: ModerationQueueProps): React.JSX.Element;
```

## Connections to Other Files
- Consumes `ModerationQueueItem` and `PageMeta` from `frontend/src/lib/api/types.ts`.
- Rendered inside `frontend/src/app/moderator/page.tsx` (`frontend/src/app/(app)/moderator/page.tsx`, consolidating legacy `(app)/moderator/queue/page.tsx`) and optionally the escalated-items tab in `frontend/src/app/admin/page.tsx`.
- Coordinates selection (`onSelectItem`) with `frontend/src/components/moderation/ReviewPanel.tsx` (which loads `api.moderation.getDetail(resourceId)`).
- Displays rows returned by `GET /api/v1/moderation/queue` and `GET /api/v1/admin/moderation/escalated` (`services/moderation-search/internal/handler/moderation.go`, `services/moderation-search/internal/repository/moderation_repo.go`).

## Endpoints / Logic Owned
- **Queue Table Columns & Responsive Row Layout (`MOD2`, `PER4`)**:
  - Preserves server-supplied oldest-first ordering (`pending_since ASC`) with no client-side re-sorting that would obscure aging items.
  - Columns rendered on desktop (`md:table`) and stacked cards on narrow viewports:
    1. **Resource**: truncated `item.title` (`line-clamp-1`, full title in `title` tooltip), `resource_type_name` pill, content badge (`file_count` file(s) via `<FileText />` or `"External Link"` via `<Link2 />`), `duplicate_count > 0` amber warning badge (`"{n} duplicate flag(s)"`), and `is_own_upload` badge (`"Own upload"`).
    2. **Course / Offering (`CAT3`)**: `course_code` + `school_abbreviation`, truncated `course_title`, and offering line (`formatOfferingSummary`: `${term_season} ${term_year}` or `"Term: Not sure"`, `·`, `instructor_name ?? "Instructor: Not sure"`).
    3. **Uploader (`PROF4`, `SEC7`)**: `uploader_name` + optional `uploader_year_tag` badge (`"Freshie"`, `"Sophomore"`, `"Junior"`, `"Year 4"`, `"Senior (OG)"`, `"Alumni"`). Never renders email.
    4. **Submitted (`pending_since`)**: relative age (e.g., `"3h ago"`, `"2d ago"`) with ISO/local datetime tooltip (`<time dateTime={item.pending_since}>`).
    5. **Escalation Deadline (`MOD7`, 72h SLA)**: computed via `formatEscalationDeadline(item.escalation_at, item.is_escalated)`:
       - `escalated` (`is_escalated || diffMs <= 0`): red badge `"Escalated (>72h)"` (`"Admin review required"` tooltip when `!isAdmin`).
       - `urgent` (`< 12h` remaining): high-contrast red/rose badge (e.g., `"Due in 4h"`).
       - `warning` (`< 24h` remaining): amber badge (e.g., `"Due in 18h"`).
       - `normal` (`>= 24h` remaining): neutral slate badge (e.g., `"2d left"`).
    6. **Action**: `"Review"` button (`aria-label={`Review ${item.title}`}`) calling `onSelectItem(item.resource_id)`, highlighting the active row (`selectedResourceId === item.resource_id`).
- **Pagination Bar (`PER4`)**:
  - Renders current page (`Page {pagination.page}`), optional item range / total (`pagination.total !== undefined`), `"Previous"` button disabled when `pagination.page <= 1 || loading`, and `"Next"` button disabled when `!pagination.has_more || loading`.
- **Loading & Empty States**:
  - Shows accessible skeleton rows while `loading && items.length === 0`, and subtle loading overlay/spinner when paginating existing rows.
  - When `!loading && items.length === 0`, renders a clean `"Queue is clear"` empty state indicating no pending resources match the active scope/filter.

## DB Tables & Columns Touched
- None directly (presentational component); displays projections originating from:
  - `public.moderation_queue` (`resource_id`, `course_id`, `pending_since`, `escalation_at`)
  - `public.resources` (`id`, `title`, `status`, `uploader_id`, `pending_since`)
  - `public.course_offerings` (`course_id`, `term_id`, `instructor_id`), `public.courses` (`code`, `title`), `public.schools` (`abbreviation`), `public.terms` (`season`, `year`), `public.instructors` (`name`), `public.resource_types` (`name`)
  - `public.resource_revisions` (`content_kind`), `public.resource_files` (count only), `public.resource_duplicate_flags` (count only), `public.profile_directory` (`display_name`, `year_tag`).

## Error Handling
- Handles optional fields (`uploader_year_tag`, `term_season`, `term_year`, `instructor_name`, `pagination.total`) safely without rendering `"undefined"` or `"null"`.
- Guards against invalid/unparseable `escalation_at` or `pending_since` timestamps (`Number.isNaN(date.getTime())` falls back to `"—"` rather than `"NaNd"`).
- Never triggers network calls directly; relies on parent page error handling (`401`, `403`, `5xx`).

## Config / Env Vars
- None.

## Test Notes
- Component tests (`src/components/moderation/ModerationQueue.test.tsx` via Vitest + `@testing-library/react`):
  - Renders rows in exact input order (`pending_since ASC`), displays `course_code`, `uploader_year_tag`, and `"Not sure"` when `term_season`/`instructor_name` are omitted.
  - Highlights `escalation_at < 24h` in warning/urgent tones (`< 12h` red urgent, `12h..24h` amber) and renders `"Escalated (>72h)"` when `is_escalated === true`.
  - Renders `duplicate_count` badge when `> 0` and `"Own upload"` badge when `is_own_upload === true`, without rendering any `<a href>` download URL (`CHK7`) or email address (`SEC7`).
  - Clicking `"Review"` invokes `onSelectItem(item.resource_id)` and applies selected row highlight when `selectedResourceId` matches.
  - Pagination enables `"Previous"` only when `pagination.page > 1` and `"Next"` only when `pagination.has_more === true`, invoking `onPageChange(page +/- 1)`.
