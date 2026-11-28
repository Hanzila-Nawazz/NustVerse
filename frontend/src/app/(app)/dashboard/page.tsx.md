# `frontend/src/app/(app)/dashboard/page.tsx`

## Purpose
Authenticated student home dashboard served at `/dashboard` (`SRCH6`, `SRCH7`, `RES4`, `UPL5`, `UPL8`, `NOTF4`, `NOTF5`, `PER2`). Aggregates a personalized quick-search hero, programme-scoped recent published resources, daily upload quota status (`15/day` in `Asia/Karachi`), followed courses, saved bookmarks, recent personal contributions with workflow status badges, and unread notification previews inside `<AppShell>`.

**Architectural & Contradiction Reconciliation**:
- **Route-group collision & canonical path**: In Next.js App Router, `(app)` is a route group omitted from URLs, so `frontend/src/app/(app)/dashboard/page.tsx` and `frontend/src/app/dashboard/page.tsx` both resolve to **`/dashboard`** and **cannot coexist** in the same build. Per `blueprint/CHECKLIST.md`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/middleware.ts`, and `frontend/src/app/dashboard/page.tsx.md`, **`frontend/src/app/dashboard/page.tsx`** is the canonical file path (or if `(app)` route-group folders are chosen instead, this file is the sole `/dashboard` page, `frontend/src/app/dashboard/page.tsx` must not exist, and outer `<AppShell>` is omitted if `(app)/layout.tsx` provides it).
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Replaces legacy `identity.ts` / `resource.ts` (`identity.getCourses`, `resource.listMyUploads`)**: Uses canonical `frontend/src/lib/api/client.ts` + `frontend/src/lib/api/types.ts` (`api.profile.getMe`, `api.upload.getMyQuota`, `api.search.searchResources`, `api.resources.listMyBookmarks`, `api.upload.listMyContributions`, `api.notifications.listCourseFollows`, `api.notifications.list`).
  2. **Replaces Server Component stub with resilient `Promise.allSettled` hydration & auth guards**: Edge gating runs in `frontend/src/middleware.ts` (`AUTH4`, `PROF1`), while client hydration isolates failures across `identity-catalogue`, `resource`, and `moderation-search` so one degraded widget never crashes the dashboard.
  3. **Adds missing student workflows (`UPL8`, `RES4`, `NOTF4`, `NOTF5`, `SRCH7`)**: Integrates `<SearchBar size="lg" />`, `<ResourceCard compact />`, daily upload quota progress, bookmarks with optimistic removal, followed courses with unfollow toggle, and unread notifications preview.
  4. **Uses exact 9 SQL resource statuses (`20261125000300`)**: `statusBadgeMeta` covers `draft`, `processing`, `pending_review`, `published`, `changes_requested`, `rejected`, `hidden`, `archived`, and `check_failed`.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState } from "react"`
- `import Link from "next/link"`
- `import { useRouter } from "next/navigation"`
- `import { AlertCircle, Bell, Bookmark, BookMarked, FileUp, Loader2, PlusCircle, RefreshCw, Sparkles, Trash2 } from "lucide-react"`
- `import { AppShell } from "@/components/layout/AppShell"`
- `import { ResourceCard } from "@/components/resource/ResourceCard"`
- `import { SearchBar } from "@/components/search/SearchBar"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { BookmarkItem, ContributionSummary, CourseFollowItem, MyProfile, NotificationItem, ResourceStatus, SearchResultItem, UploadQuotaStatus } from "@/lib/api/types"`

## Exports
```tsx
export default function DashboardPage(): React.JSX.Element;
```

Internal state, types & helpers:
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
}

function contributionHref(item: ContributionSummary): string;
function statusBadgeMeta(status: ResourceStatus): { label: string; className: string };
```

## Connections to Other Files
- Wrapped in `<AppShell initialProfile={state.profile}>` (`frontend/src/components/layout/AppShell.tsx`) rather than legacy `(app)/layout.tsx` (omit outer `<AppShell>` only if `(app)/layout.tsx` provides it).
- Protected at edge by `frontend/src/middleware.ts` (`AUTH4`, `PROF1`).
- Embeds `<SearchBar size="lg" />` (`frontend/src/components/search/SearchBar.tsx`) and `<ResourceCard compact />` (`frontend/src/components/resource/ResourceCard.tsx`).
- Calls `frontend/src/lib/api/client.ts` (consuming contracts from `frontend/src/lib/api/types.ts`):
  - `api.profile.getMe()` -> `services/identity-catalogue/internal/handler/profile.go`
  - `api.upload.getMyQuota()`, `api.upload.listMyContributions({ page: 1, per_page: 6 })`, `api.resources.listMyBookmarks({ page: 1, per_page: 6 })`, `api.resources.removeBookmark(id)` -> `services/resource/internal/handler/{upload,interaction}.go`
  - `api.search.searchResources({ programme_id, sort: "newest", page: 1 })`, `api.notifications.listCourseFollows({ page: 1, per_page: 8 })`, `api.notifications.unfollowCourse(courseId)`, `api.notifications.list({ unread_only: true, page: 1, per_page: 5 })` -> `services/moderation-search/internal/handler/{search,notification}.go`.
- Links to `/search`, `/courses`, `/contribute`, `/contribute?draft=<id>`, `/resources/<id>`, `/notifications`, `/profile`, `/moderator`, and `/admin`.

## Endpoints / Logic Owned
- **Profile Gate & Parallel Hydration (`loadDashboard`)**:
  - Fetches `api.profile.getMe()` first; redirects unauthenticated (`401`) to `/login?next=/dashboard`, incomplete profiles (`!profile.is_profile_complete` or `403 profile_incomplete`) to `/onboarding`, and suspended accounts (`profile.is_suspended` or `403 account_suspended`) to `/profile?suspended=1`.
  - Runs `Promise.allSettled` across:
    1. `api.upload.getMyQuota()` -> `GET /api/v1/me/upload-quota`
    2. `api.search.searchResources({ programme_id: profile.programme_id, sort: "newest", page: 1 })` -> `GET /api/v1/search` (top 6 cards displayed; `"View all"` links to `/search?programme_id=${profile.programme_id}`)
    3. `api.resources.listMyBookmarks({ page: 1, per_page: 6 })` -> `GET /api/v1/me/bookmarks`
    4. `api.upload.listMyContributions({ page: 1, per_page: 6 })` -> `GET /api/v1/me/resources`
    5. `api.notifications.listCourseFollows({ page: 1, per_page: 8 })` -> `GET /api/v1/me/course-follows`
    6. `api.notifications.list({ unread_only: true, page: 1, per_page: 5 })` -> `GET /api/v1/me/notifications?unread_only=true`
- **Welcome Banner, Quota & Contribution Links (`PROF6`, `UPL8`, `UPL5`)**:
  - Displays `profile.display_name`, `profile.programme_name`, `profile.year_tag`, and daily upload quota (`"${quota.used_today} / ${quota.daily_limit} uploads today (${quota.timezone})"`).
  - `contributionHref(item)` sends `"published"` items to `/resources/${item.id}` and editable/failed items (`"draft"`, `"changes_requested"`, `"check_failed"`, `"rejected"`, `"archived"`) to `/contribute?draft=${item.id}`.
- **Interactive Bookmark & Follow Sync (`RES4`, `NOTF4`)**:
  - `handleRemoveBookmark(resourceId)`: optimistically removes bookmark from `bookmarks`, syncs `is_bookmarked: false` in `programmeFeed`, calls `api.resources.removeBookmark(resourceId)`, and rolls back on `ApiError`.
  - `handleUnfollowCourse(courseId)`: optimistically removes course from `follows`, calls `api.notifications.unfollowCourse(courseId)`, and rolls back on `ApiError`.
  - `<ResourceCard onBookmarkChange={...} />` refreshes/updates the bookmarks panel when toggling directly from the programme feed.

## DB Tables & Columns Touched
None directly from browser; consumes Kong-fronted endpoints reading/writing:
- `public.profiles`, `public.profile_directory`, `public.programmes`, `public.user_roles`
- `public.upload_daily_usage` (`user_id`, `upload_date`, `submission_count`), `public.platform_settings` (`daily_upload_limit`, `upload_timezone`)
- `public.resource_search_documents`, `public.resources` (`id`, `title`, `status`, `uploader_id`, `offering_id`, `published_at`, `updated_at`), `public.programme_courses`
- `public.bookmarks` (`user_id`, `resource_id`, `created_at`), `public.course_follows` (`user_id`, `course_id`, `created_at`), `public.notifications` (`id`, `user_id`, `event_id`, `kind`, `created_at`, `read_at`).

## Error Handling
- `ApiError` `401` -> `/login?next=/dashboard`; `403 profile_incomplete` -> `/onboarding`; `403 account_suspended` -> `/profile?suspended=1`.
- Partial failure isolation via `Promise.allSettled`: degraded panels display inline `SectionErrors` alerts with per-panel `Retry` actions while remaining panels stay functional.
- Optimistic `removeBookmark` and `unfollowCourse` mutations roll back state on error and show an inline banner.

## Config / Env Vars
- None directly (relies on `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts`).

## Test Notes
- Component tests (`src/app/(app)/dashboard/page.test.tsx` via Vitest + `@testing-library/react` with mocked `api` and `next/navigation`):
  - Renders `display_name`, `programme_name`, `year_tag`, and quota (`2 / 15`) when hydrated.
  - Queries `api.search.searchResources` with `profile.programme_id` and renders `<ResourceCard />` items.
  - Routes `draft`/`changes_requested`/`check_failed` contributions to `/contribute?draft=<id>` and `published` items to `/resources/<id>`.
  - Keeps healthy widgets visible when one section rejects (`503`) and triggers retry cleanly.
  - Reverts optimistic bookmark/follow removal when the API delete rejects.
