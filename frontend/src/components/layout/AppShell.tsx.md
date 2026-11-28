# `frontend/src/components/layout/AppShell.tsx`

## Purpose
Authenticated application navigation shell for NustVerse (`AUTH4`, `PROF1`, `MOD1`, `NOTF5`, `ADM1-5`, `PER2`). Renders the persistent responsive top navigation bar (brand link, embedded `<SearchBar />`, Contribute CTA, notification bell with live unread badge, user menu with sign-out), mobile slide-down navigation drawer, role-gated `/moderator` and `/admin` navigation items, high-contrast suspension warning banner, and client-side account-state redirect guards around protected page content.

**Architectural & Contradiction Reconciliation**:
- **Moves `NOTIFICATIONS_UPDATED_EVENT` into canonical `Exports`**: Aligns with `frontend/src/app/notifications/page.tsx`, which imports `{ AppShell, NOTIFICATIONS_UPDATED_EVENT } from "@/components/layout/AppShell"`.
- **Fixes suspended-vs-incomplete redirect precedence (`middleware.ts.md`, `profile/page.tsx.md`)**: Checks `!profile.is_suspended` before redirecting `!profile.is_profile_complete` users to `/onboarding`, so a suspended account always stays on `/profile` to inspect `suspension_reason` and file `"account_issue"` appeals rather than bouncing to `/onboarding`.
- **Aligns `ApiError` redirects (`client.ts.md`, `middleware.ts.md`)**: Handles `isUnauthorized` (`401` -> `/login?next=...`), `isEmailNotVerified` (`403 email_not_verified` -> `/login?verify=1`), `isAccountSuspended` (`403 account_suspended`), and `isProfileIncomplete` (`403 profile_incomplete` -> `/onboarding`).
- **Uncontrolled `<SearchBar />` compatibility (`SearchBar.tsx.md`)**: Embeds `<SearchBar />` with zero required props (`SearchBar` manages local query state, `200ms` debounced `api.search.suggest`, and router navigation to `/search`).

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState, type ReactNode } from "react"`
- `import Link from "next/link"`
- `import { usePathname, useRouter } from "next/navigation"`
- `import { AlertTriangle, Bell, BookOpen, LogOut, Menu, PlusCircle, Search, Shield, ShieldCheck, User, X } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { MyProfile, RoleCode } from "@/lib/api/types"`
- `import { signOutSession, subscribeAuthState } from "@/lib/supabase/client"`
- `import { SearchBar } from "@/components/search/SearchBar"`

## Exports
```tsx
export const NOTIFICATIONS_UPDATED_EVENT = "nustverse:notifications-updated";

export interface AppShellProps {
  children: ReactNode;
  initialProfile?: MyProfile | null;
  hideSearchBar?: boolean;
}

export function AppShell({
  children,
  initialProfile = null,
  hideSearchBar = false,
}: AppShellProps): React.JSX.Element;
```

Internal helpers & types:
```ts
interface NavItem {
  href: string;
  label: string;
  matchPrefix: string;
  roles?: RoleCode[];
}

function hasAnyRole(profile: MyProfile | null, required?: RoleCode[]): boolean;
function isActiveNav(pathname: string, matchPrefix: string): boolean;
```

## Connections to Other Files
- Imports `api` and `ApiError` from `frontend/src/lib/api/client.ts` (`api.profile.getMe()`, `api.notifications.unreadCount()`).
- Imports `MyProfile` and `RoleCode` from `frontend/src/lib/api/types.ts`.
- Imports `signOutSession` and `subscribeAuthState` from `frontend/src/lib/supabase/client.ts`.
- Embeds `<SearchBar />` from `frontend/src/components/search/SearchBar.tsx` in the desktop header and mobile drawer.
- Wraps authenticated pages under `frontend/src/app/`:
  - `frontend/src/app/dashboard/page.tsx` (passes `initialProfile={state.profile}`)
  - `frontend/src/app/search/page.tsx`
  - `frontend/src/app/resources/[id]/page.tsx`
  - `frontend/src/app/contribute/page.tsx`
  - `frontend/src/app/profile/page.tsx` (passes `initialProfile={profile}`)
  - `frontend/src/app/users/[id]/page.tsx`
  - `frontend/src/app/notifications/page.tsx`
  - `frontend/src/app/moderator/page.tsx`
  - `frontend/src/app/admin/page.tsx`
- Listens for `NOTIFICATIONS_UPDATED_EVENT` (`"nustverse:notifications-updated"`) dispatched by `frontend/src/app/notifications/page.tsx` after single or bulk mark-read mutations.

## Endpoints / Logic Owned
- **Profile Hydration & Auth State Synchronization**:
  - Initializes `profile` from `initialProfile` and syncs via `useEffect` whenever a parent page updates `initialProfile` after its own `getMe()` call; if `initialProfile` is null on mount, calls `api.profile.getMe()`.
  - Subscribes to `subscribeAuthState`; on `"SIGNED_OUT"`, clears `profile` (`null`), resets `unreadCount` (`0`), and calls `router.replace("/login")`; on `"SIGNED_IN"` or `"TOKEN_REFRESHED"`, re-fetches `api.profile.getMe()` when `profile` is null.
- **Unread Notification Badge (`NOTF5`)**:
  - When `profile?.is_profile_complete && !profile.is_suspended`:
    - Calls `api.notifications.unreadCount()` on mount, on `pathname` changes, and whenever `window` receives `NOTIFICATIONS_UPDATED_EVENT`.
    - Renders numeric badge (`1..99`) or `"99+"` when `unreadCount > 99`; hides badge when `unreadCount === 0`.
- **Navigation Structure & Role Gating (`MOD1`, `ADM1-5`)**:
  - Primary student links (visible when `profile?.is_profile_complete && !profile.is_suspended`):
    - `Dashboard` (`/dashboard`)
    - `Search` (`/search`)
    - `Contribute` (`/contribute`)
    - `Notifications` (`/notifications`)
    - `Profile` (`/profile`)
  - Role-gated links (evaluated via `hasAnyRole(profile, item.roles)`):
    - `Moderation` (`/moderator`) — visible when `profile.roles` includes `"moderator"` or `"administrator"`.
    - `Admin` (`/admin`) — visible when `profile.roles` includes `"administrator"`.
  - Mobile drawer toggles via `<Menu />` / `<X />` and auto-closes whenever `pathname` changes.
- **Suspension & Onboarding Redirect Containment (`AUTH4`, `PROF1`)**:
  - If `profile?.is_suspended === true`: renders a persistent high-contrast warning banner showing `profile.suspension_reason` (when present) and a link to `/profile` (support appeal section), hides `<SearchBar />` and the `Contribute` CTA, and limits visible navigation to `Profile` and `Sign out`.
  - Else if `profile && !profile.is_profile_complete && pathname !== "/onboarding" && pathname !== "/profile"`: calls `router.replace("/onboarding")`.
- **Sign Out Flow**:
  - `handleSignOut()` sets `signingOut = true`, closes open menus, awaits `signOutSession()`, clears `profile`, and calls `router.replace("/login")`.

## DB Tables & Columns Touched
- None directly from browser; consumes:
  - `GET /api/v1/me/profile` (`auth.users`, `public.profiles`, `public.profile_directory`, `public.user_roles`, `public.moderator_scopes` via `identity-catalogue`)
  - `GET /api/v1/me/notifications/unread-count` (`public.notifications` via `moderation-search`).

## Error Handling
- `ApiError` with `isUnauthorized` (`401`) -> redirects via `router.replace(\`/login?next=${encodeURIComponent(pathname)}\`)` without rendering broken private controls.
- `ApiError` with `isEmailNotVerified` (`403 email_not_verified`) -> redirects via `router.replace("/login?verify=1")`.
- `ApiError` with `isProfileIncomplete` (`403 profile_incomplete`) -> redirects via `router.replace("/onboarding")`.
- `ApiError` with `isAccountSuspended` (`403 account_suspended`) -> fetches `api.profile.getMe()` (accessible under `Authenticate`) to populate `suspension_reason` and display the suspension containment banner.
- Non-fatal `api.notifications.unreadCount()` failures degrade silently (leave `unreadCount` unchanged / `0`) so transient `moderation-search` degradation never blocks resource browsing or uploads.
- `signOutSession()` errors never block redirect to `/login`.

## Config / Env Vars
- None directly (uses `NEXT_PUBLIC_API_URL` via `frontend/src/lib/api/client.ts` and `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` via `frontend/src/lib/supabase/client.ts`).

## Test Notes
- Component tests (`src/components/layout/AppShell.test.tsx` via Vitest + `@testing-library/react` with mocked `next/navigation`, `api`, and `signOutSession`):
  - Student role (`roles: ["student"]`) renders `Dashboard`, `Search`, `Contribute`, `Notifications`, `Profile`, and omits `Moderation` and `Admin`.
  - `moderator` role renders `Moderation` and omits `Admin`; `administrator` role renders both `Moderation` and `Admin`.
  - Unread badge displays `"5"` for `unread_count: 5`, `"99+"` for `unread_count: 140`, and re-fetches upon `window.dispatchEvent(new Event(NOTIFICATIONS_UPDATED_EVENT))`.
  - Suspended profile (`is_suspended: true`, even when `is_profile_complete: false`) hides `<SearchBar />` and `Contribute`, renders `suspension_reason`, and does NOT redirect to `/onboarding`.
  - Incomplete non-suspended profile on `/search` redirects to `/onboarding`.
  - Clicking `Sign out` calls `signOutSession()` and navigates to `/login`.
