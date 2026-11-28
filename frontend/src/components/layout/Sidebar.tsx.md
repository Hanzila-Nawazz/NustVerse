# `frontend/src/components/layout/Sidebar.tsx`

## Purpose
Responsive primary navigation sidebar and mobile slide-over drawer for authenticated NustVerse pages (`AUTH4`, `PROF1`, `MOD1`, `NOTF5`, `ADM1-5`, `SEC7`). Renders active-route highlighted links tailored to the student's verification, completion, suspension, and role state (`student`, `moderator`, `administrator`), displays live unread notification counts, and enforces containment when an account is suspended or incomplete.

**Architectural & Contradiction Reconciliation**:
- **Consolidation with `frontend/src/components/layout/AppShell.tsx`**: In the canonical `blueprint/CHECKLIST.md` frontend architecture, `AppShell.tsx` integrates the persistent navigation bar and mobile drawer directly, superseding the earlier `(app)/layout.tsx` (`Navbar` + `Sidebar`) split. If `Sidebar.tsx` is kept as a dedicated navigation panel/drawer component composed by `AppShell.tsx` (or `(app)/layout.tsx`), it MUST consume `MyProfile` / `RoleCode` from `frontend/src/lib/api/types.ts` and enforce the exact canonical routes and guards below.
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Replaces non-existent routes (`/upload`, `/bookmarks`, `/moderator/queue`) with canonical routes**:
     - `"Contribute"` -> `/contribute` (replacing `/upload`; `"My Contributions"` -> `/contribute#my-contributions` or `/contribute`).
     - `"Bookmarks"` -> `/dashboard#bookmarks` (bookmarks widget lives on `/dashboard` per `frontend/src/app/dashboard/page.tsx`, or omit separate route until dedicated page exists).
     - `"Moderation"` -> `/moderator` (replacing `/moderator/queue`, consolidated in `frontend/src/app/moderator/page.tsx` and `(app)/moderator/page.tsx.md`).
  2. **Adds missing `"Notifications"` & `"Profile"` links (`NOTF5`, `PROF3`)**: Includes `/notifications` with live `unreadCount` badge (capped `"99+"`) and `/profile`.
  3. **Canonical `"My Courses"` shortcut (`CAT2`, `dashboard/page.tsx`, `(app)/courses/page.tsx`)**: Links `"Courses"` to `/courses` (and optionally a programme shortcut `/search?programme_id=${profile.programme_id}` when `profile?.programme_id` is set).
  4. **Suspended & incomplete-profile containment (`PROF1`, `ADM2`, `AppShell.tsx`, `middleware.ts`)**: When `profile?.is_suspended` is `true`, hides all resource, search, course, contribute, notification, moderator, and admin links, showing only `/profile` (`"Account & Appeals"`) and Sign Out. When `!profile?.is_profile_complete`, shows only `/onboarding` and Sign Out.
  5. **Privacy in persistent chrome (`SEC7`)**: Footer summary shows `profile.display_name`, `profile.year_tag`, and role badge — never `profile.email`.

## Imports
- `"use client"` directive at top of file.
- `import { useEffect, type ComponentType } from "react"`
- `import Link from "next/link"`
- `import { usePathname } from "next/navigation"`
- `import { Bell, BookOpen, GraduationCap, LayoutDashboard, LogOut, PlusCircle, Search, Shield, ShieldCheck, User, X } from "lucide-react"`
- `import type { MyProfile, RoleCode } from "@/lib/api/types"`

## Exports
```tsx
export interface SidebarProps {
  profile: MyProfile | null;
  unreadCount?: number;
  mobileOpen?: boolean;
  onClose?: () => void;
  onSignOut?: () => void;
  signingOut?: boolean;
}

export interface SidebarNavItem {
  href: string;
  label: string;
  matchPrefix: string;
  icon: ComponentType<{ className?: string }>;
  roles?: RoleCode[];
  badge?: string | null;
}

export function hasAnyRole(profile: MyProfile | null, required?: RoleCode[]): boolean;
export function isActiveNavItem(pathname: string, matchPrefix: string): boolean;
export function buildSidebarNavItems(
  profile: MyProfile | null,
  unreadCount: number
): SidebarNavItem[];

export function Sidebar({
  profile,
  unreadCount = 0,
  mobileOpen = false,
  onClose,
  onSignOut,
  signingOut = false,
}: SidebarProps): React.JSX.Element;
```

## Connections to Other Files
- Consumes `MyProfile` and `RoleCode` types from `frontend/src/lib/api/types.ts`.
- Rendered inside `frontend/src/components/layout/AppShell.tsx` (or legacy `frontend/src/app/(app)/layout.tsx` alongside `Navbar.tsx`, which triggers `mobileOpen` via its hamburger toggle).
- Links to canonical App Router pages:
  - `/dashboard` (`frontend/src/app/dashboard/page.tsx`)
  - `/courses` (`frontend/src/app/(app)/courses/page.tsx`)
  - `/search` (`frontend/src/app/search/page.tsx`)
  - `/contribute` (`frontend/src/app/contribute/page.tsx`)
  - `/notifications` (`frontend/src/app/notifications/page.tsx`)
  - `/profile` (`frontend/src/app/profile/page.tsx`)
  - `/onboarding` (`frontend/src/app/onboarding/page.tsx`)
  - `/moderator` (`frontend/src/app/moderator/page.tsx` / `frontend/src/app/(app)/moderator/page.tsx`)
  - `/admin` (`frontend/src/app/admin/page.tsx`)

## Endpoints / Logic Owned
- **Navigation Item Resolution (`buildSidebarNavItems`)**:
  - **If `!profile`**: returns `[]` (skeleton placeholders while `AppShell` hydrates `getMe()`).
  - **If `profile.is_suspended`**: returns only `[{ href: "/profile", label: "Account & Appeals", matchPrefix: "/profile", icon: User }]`.
  - **If `!profile.is_profile_complete`**: returns only `[{ href: "/onboarding", label: "Complete Setup", matchPrefix: "/onboarding", icon: GraduationCap }]`.
  - **If active complete student (`is_profile_complete && !is_suspended`)**:
    1. Core links:
       - `Dashboard` (`/dashboard`)
       - `Courses` (`/courses`)
       - `Search` (`/search`)
       - `Contribute` (`/contribute`)
       - `Notifications` (`/notifications`, `badge`: `unreadCount > 99 ? "99+" : unreadCount > 0 ? String(unreadCount) : null`)
       - `Profile` (`/profile`)
    2. Role-gated links (checked via `hasAnyRole(profile, item.roles)`):
       - `Moderation` (`/moderator`, `roles: ["moderator", "administrator"]`, `MOD1`)
       - `Admin` (`/admin`, `roles: ["administrator"]`, `ADM1-5`)
- **Active Route Highlighting (`isActiveNavItem`)**:
  - Uses `usePathname()`. Returns `true` when `pathname === matchPrefix || pathname.startsWith(matchPrefix + "/")` and sets `aria-current="page"` on the active `<Link>`.
- **Responsive Desktop + Mobile Drawer Behavior**:
  - Desktop (`lg:flex lg:w-64 lg:flex-col`): static left navigation rail with scrollable nav links and compact footer user summary (`display_name`, `year_tag`, `programme_name`).
  - Mobile (`lg:hidden`): renders slide-over drawer + semi-transparent backdrop only when `mobileOpen === true`.
  - Registers a `keydown` listener for `Escape` while `mobileOpen` is `true`, calling `onClose()`; clicking any `<Link>` or the backdrop also invokes `onClose()` so navigation immediately collapses the drawer.
- **Sign Out Button**:
  - Invokes `onSignOut()` when provided, showing disabled spinner state while `signingOut === true`.

## DB Tables & Columns Touched
None; pure UI presentation component driven by `MyProfile` and `unreadCount` props supplied by `AppShell` (`public.profiles`, `public.user_roles`, `public.notifications`).

## Error Handling
- Handles `profile === null` gracefully (renders non-interactive loading skeleton rather than crashing or flashing privileged links).
- Never throws if `unreadCount` is negative or `NaN` (clamps `Math.max(0, Math.floor(unreadCount))`).
- Never renders `Moderation` or `Admin` links if `profile.roles` is undefined or empty.

## Config / Env Vars
- None directly.

## Test Notes
- Component tests (`src/components/layout/Sidebar.test.tsx` via Vitest + `@testing-library/react` with mocked `usePathname`):
  - Student profile (`roles: ["student"]`) renders `Dashboard`, `Courses`, `Search`, `Contribute`, `Notifications`, `Profile`, and omits `Moderation` and `Admin`.
  - Moderator profile (`roles: ["student", "moderator"]`) renders `Moderation` (`/moderator`) and omits `Admin`; Administrator renders both.
  - Suspended profile (`is_suspended: true`) renders ONLY `Account & Appeals` (`/profile`) and hides `Search`, `Contribute`, `Courses`, `Moderation`, and `Admin`.
  - Incomplete profile (`is_profile_complete: false`) renders ONLY `Complete Setup` (`/onboarding`).
  - Highlights active route (`aria-current="page"`) on `/courses/123` (`Courses`) and `/moderator` (`Moderation`), caps badge at `"99+"` for `unreadCount = 120`, never renders `profile.email`, and closes mobile drawer on `Escape` or link click.
