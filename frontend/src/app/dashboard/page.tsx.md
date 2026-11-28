# `frontend/src/app/dashboard/page.tsx`

## Purpose
Authenticated student home dashboard at `/dashboard` (`SRCH6`, `SRCH7`, `RES4`, `UPL5`, `UPL8`, `NOTF4`, `NOTF5`, `PER2`). Aggregates a personalized quick-search hero, programme-scoped recent published resources, daily upload quota status (`Asia/Karachi`), followed courses, saved bookmarks, recent personal contributions with workflow status badges, and unread notification previews inside `<AppShell />`.

**Architectural & Contradiction Reconciliation**:
- **Removes invalid `size` prop on `<SearchBar />` (`SearchBar.tsx.md`)**: `SearchBarProps` accepts `className` and `placeholder` (no `size` prop); hero sizing is applied via `className` so `tsc --noEmit` succeeds.
- **Exact DB table alignment (`20261125000300`)**: Daily upload quota reads `public.upload_daily_usage` and `public.platform_settings` (not non-existent `public.upload_quotas`).
- **Complete 9-state `contributionHref` & TypeScript profile guards (`contribute/page.tsx.md`, `types.ts.md`)**: Guards `profile.is_suspended` and `!profile.is_profile_complete || !profile.programme_id` before passing `programme_id` to `searchResources`, and routes `"published"` contributions to `/resources/${item.id}` while routing all non-published statuses (`draft`, `processing`, `pending_review`, `changes_requested`, `rejected`, `hidden`, `archived`, `check_failed`) to `/contribute?draft=${item.id}`.
- **Synchronizes `ResourceCard` callbacks (`ResourceCard.tsx.md`)**: Handles `onBookmarkChange(resourceId, bookmarked, bookmarkCount)` and `onHelpfulChange(resourceId, hasVoted, helpfulCount)` consistently across `programmeFeed` and `bookmarks`.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter } from "next/navigation"`
- `import { AlertCircle, Bell, Bookmark, BookMarked, Loader2, PlusCircle, RefreshCw, Trash2, UploadCloud } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { ResourceCard } from "@/components/resource/ResourceCard"`
- `import { SearchBar } from "@/components/search/SearchBar"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { BookmarkItem, ContributionSummary, CourseFollowItem, MyProfile, NotificationItem, ResourceStatus, SearchResultItem, UploadQuotaStatus } from "@/lib/api/types"`

## Exports
```tsx
export default function DashboardPage(): React.JSX.Element;
```

Internal helpers & state:
```ts
interface DashboardState {
  profile: MyProfile | null;
  quota: UploadQuotaStatus | null;
  programmeFeed: SearchResultItem[];
  bookmarks: BookmarkItem[];
  contributions: ContributionSummary[];
  follows: CourseFollowItem[];
  unreadNotifications: NotificationItem[];
}

interface SectionErrors {
  feed?: string;
  bookmarks?: string;
  contributions?: string;
  follows?: string;
  notifications?: string;
  quota?: string;
}

function contributionHref(item: ContributionSummary): string;
function statusBadgeMeta(status: ResourceStatus): { label: string; className: string };
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={state.profile}>` from `frontend/src/components/layout/AppShell.tsx`.
- Embeds `<SearchBar className="max-w-2xl" placeholder="Search notes, past papers, or courses in your programme..." />` (`frontend/src/components/search/SearchBar.tsx`) and `<ResourceCard compact onBookmarkChange={...} onHelpfulChange={...} />` (`frontend/src/components/resource/ResourceCard.tsx`).
- Calls `frontend/src/lib/api/client.ts` methods across all three Go microservices:
  - `identity-catalogue`: `api.profile.getMe()`
  - `resource`: `api.upload.getMyQuota()`, `api.upload.listMyContributions({ page: 1, per_page: 6 })`, `api.resources.listMyBookmarks({ page: 1, per_page: 6 })`, `api.resources.removeBookmark(resourceId)`
  - `moderation-search`: `api.search.searchResources({ programme_id, sort: "newest", page: 1 })`, `api.notifications.listCourseFollows({ page: 1, per_page: 8 })`, `api.notifications.unfollowCourse(courseId)`, `api.notifications.list({ unread_only: true, page: 1, per_page: 5 })`.
- Links to `/search`, `/search?programme_id=<id>`, `/search?course_id=<id>`, `/contribute`, `/contribute?draft=<id>`, `/resources/<id>`, `/notifications`, and `/profile`.

## Endpoints / Logic Owned
- **Account Gate & Parallel Hydration (`loadDashboard`)**:
  - Fetches `api.profile.getMe()` first:
    - If `!profile.email_verified`: `router.replace("/login?verify=1")`.
    - If `profile.is_suspended`: `router.replace("/profile?suspended=1")`.
    - If `!profile.is_profile_complete || !profile.programme_id`: `router.replace("/onboarding")`.
  - Once active complete profile is confirmed, runs `Promise.allSettled([...])` concurrently:
    1. `api.upload.getMyQuota()`
    2. `api.search.searchResources({ programme_id: profile.programme_id, sort: "newest", page: 1 })` (sliced client-side to top 6 cards, with `"View all"` linking to `/search?programme_id=${profile.programme_id}`)
    3. `api.resources.listMyBookmarks({ page: 1, per_page: 6 })`
    4. `api.upload.listMyContributions({ page: 1, per_page: 6 })`
    5. `api.notifications.listCourseFollows({ page: 1, per_page: 8 })`
    6. `api.notifications.list({ unread_only: true, page: 1, per_page: 5 })`
- **Quota & Contribution Status Routing (`UPL8`, `MOD6`)**:
  - Displays `"${quota.used_today} / ${quota.daily_limit} uploads today (${quota.timezone})"` and disables/warns on quick new-upload CTA when `quota.remaining_today === 0` (noting drafts and replacements remain allowed).
  - `contributionHref(item)` returns `/resources/${item.id}` when `item.status === "published"`, and `/contribute?draft=${item.id}` for all other statuses (`draft`, `processing`, `pending_review`, `changes_requested`, `rejected`, `hidden`, `archived`, `check_failed`).
  - `statusBadgeMeta(status)` maps all 9 `ResourceStatus` values to accessible Tailwind pill labels.
- **Interactive Widget Synchronization (`RES4`, `RES5`, `NOTF4`)**:
  - `handleRemoveBookmark(resourceId)`: optimistically removes the item from `bookmarks`, clears `is_bookmarked: false` and decrements `bookmark_count` (`Math.max(0, item.bookmark_count - 1)`) on any matching card in `programmeFeed`, and invokes `api.resources.removeBookmark(resourceId)`.
  - `handleCardBookmarkChange(resourceId, bookmarked, bookmarkCount)`: updates matching `programmeFeed` card state and either removes from `bookmarks` (if `!bookmarked`) or refreshes `api.resources.listMyBookmarks({ page: 1, per_page: 6 })` (if `bookmarked`).
  - `handleCardHelpfulChange(resourceId, hasVoted, helpfulCount)`: keeps matching `programmeFeed` and `bookmarks` counts synchronized.
  - `handleUnfollowCourse(courseId)`: optimistically removes the course from `follows` and invokes `api.notifications.unfollowCourse(courseId)`.

## DB Tables & Columns Touched
- None directly from browser; consumes API endpoints backed by `public.profiles`, `public.profile_directory`, `public.resource_search_documents`, `public.upload_daily_usage`, `public.platform_settings`, `public.bookmarks`, `public.resources`, `public.course_follows`, and `public.notifications`.

## Error Handling
- `ApiError` `401 unauthorized` -> `router.replace("/login?next=/dashboard")`.
- `ApiError` `403 email_not_verified` -> `router.replace("/login?verify=1")`.
- `ApiError` `403 profile_incomplete` -> `router.replace("/onboarding")`.
- `ApiError` `403 account_suspended` -> `router.replace("/profile?suspended=1")`.
- Per-panel resilience via `Promise.allSettled`: if one service call rejects (e.g., `moderation-search` or `resource` returns `503`), only that panel renders a `SectionErrors` banner with a panel-scoped `Retry` button (`reloadSection`), keeping the rest of `/dashboard` usable.
- Optimistic `removeBookmark` and `unfollowCourse` mutations roll back cleanly on `ApiError` and display an inline alert.

## Config / Env Vars
- None directly (uses `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/dashboard/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Renders `display_name`, `programme_name`, `year_tag`, and daily quota (`2 / 15` in `Asia/Karachi`) when all settled promises succeed.
  - Passes `profile.programme_id` to `api.search.searchResources` and renders returned cards via `<ResourceCard />` without passing unsupported `size` props to `<SearchBar />`.
  - Routes `published` contributions to `/resources/<id>` and `draft`, `changes_requested`, `check_failed`, `pending_review`, and `rejected` contributions to `/contribute?draft=<id>`.
  - Partial failure (e.g., `notifications.list` rejects with `503`) still renders programme feed, quota, and bookmarks cleanly with an inline retry prompt on the notifications panel.
  - Clicking unfollow or remove-bookmark invokes `api.notifications.unfollowCourse` / `api.resources.removeBookmark` (syncing `programmeFeed` `is_bookmarked` / `bookmark_count`) and rolls back on failure.
