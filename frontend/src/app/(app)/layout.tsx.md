# `frontend/src/app/(app)/layout.tsx`

## Purpose
Next.js App Router route-group layout for all pages under the `(app)` route group (`AUTH4`, `PROF1`, `MOD1`, `ADM2`, `PROJECT_CONTEXT.md`). The `(app)` prefix is omitted from URLs; this layout transparently wraps child pages at paths like `/dashboard`, `/search`, `/courses`, `/moderator`, etc.

**Critical route-group collision note**: Several page paths are defined in BOTH `frontend/src/app/(app)/*/page.tsx` and in flat `frontend/src/app/*/page.tsx` files. Because Next.js App Router does not permit two route files resolving to the same URL path in the same build, **exactly one of the two must exist for each path**. Per `blueprint/CHECKLIST.md`, `frontend/src/components/layout/AppShell.tsx`, and `frontend/src/middleware.ts`, the canonical approach is `frontend/src/app/*/page.tsx` (flat layout, each page wrapping `<AppShell>` itself). If the `(app)` route-group layout strategy is adopted instead, then:
- This `(app)/layout.tsx` is authoritative for session guarding and navigation chrome.
- All corresponding flat-path `frontend/src/app/*/page.tsx` equivalents must be removed.
- Each `(app)` child page should NOT also wrap itself in `<AppShell>` (to avoid double-wrapping).

This blueprint documents **both** the guarding logic this layout owns and the `<AppShell>` / `<Sidebar>` integration it provides.

## Imports
```ts
import type { ReactNode } from "react"
import { redirect } from "next/navigation"
import { createServerSupabase } from "@/lib/supabase/server"
import { api } from "@/lib/api/client"
import { AppShell } from "@/components/layout/AppShell"
import type { MyProfile } from "@/lib/api/types"
```

This is a **Server Component** (no `"use client"` directive). It calls `createServerSupabase()` and `api.profile.getMe()` before rendering children, so there is no client-side flash of unprotected content.

## Exports
```tsx
export interface AppLayoutProps {
  children: ReactNode;
}

export default async function AppLayout({ children }: AppLayoutProps): Promise<React.JSX.Element>;
```

## Connections to Other Files
- Calls `createServerSupabase()` from `frontend/src/lib/supabase/server.ts` to obtain the current JWT from `@supabase/ssr` cookies.
- Calls `api.profile.getMe({ accessToken })` from `frontend/src/lib/api/client.ts` (which routes through Kong to `services/identity-catalogue/internal/handler/profile.go`).
- Renders `<AppShell initialProfile={profile}>` from `frontend/src/components/layout/AppShell.tsx`, which provides the top bar, navigation links, mobile drawer, unread notification badge, sign-out action, and suspension/incomplete-profile banners.
- Route-gating coordinates with `frontend/src/middleware.ts` (edge layer, fires first) so this layout is a secondary defence, not the only guard.
- Wraps all `(app)` child pages:
  - `frontend/src/app/(app)/dashboard/page.tsx` → `/dashboard`
  - `frontend/src/app/(app)/search/page.tsx` → `/search`
  - `frontend/src/app/(app)/courses/page.tsx` → `/courses`
  - `frontend/src/app/(app)/courses/[courseId]/page.tsx` → `/courses/:courseId`
  - `frontend/src/app/(app)/upload/page.tsx` → `/contribute`
  - `frontend/src/app/(app)/profile/page.tsx` → `/profile`
  - `frontend/src/app/(app)/moderator/page.tsx` → `/moderator`
  - `frontend/src/app/(app)/moderator/queue/page.tsx` → `/moderator/queue` (if kept separate)
  - `frontend/src/app/(app)/admin/page.tsx` → `/admin`
  - `frontend/src/app/(app)/resources/[resourceId]/page.tsx` → `/resources/:resourceId`

## Endpoints / Logic Owned

### Session Acquisition
```ts
const supabase = await createServerSupabase()
const { data: { session } } = await supabase.auth.getSession()
```

If `!session` or `!session.access_token`: call `redirect("/login?next=" + encodeURIComponent(pathname))` (approximating pathname via Next.js headers or passing via Server Component context).

### Email Verification Check (`AUTH3`)
If `session.user.email_confirmed_at == null`: `redirect("/login?verify=1")`.

### Profile Load + Onboarding Guard (`PROF1`, `PROJECT_CONTEXT.md`)
```ts
let profile: MyProfile | null = null
try {
  profile = await api.profile.getMe({ accessToken: session.access_token, cache: "no-store" })
} catch (err) {
  // ApiError 401 → redirect("/login")
  // ApiError 403 profile_incomplete → profile stays null; handled below
  // 5xx transient → allow through; AppShell/page-level guards still apply
}
```

Decision tree after fetching profile:
1. `profile?.is_suspended === true` AND `pathname !== "/profile"` AND `pathname !== "/login"` → `redirect("/profile?suspended=1")` (suspension containment; `/profile` is always allowed so the student can read the reason and submit a support appeal).
2. `!profile?.is_profile_complete` AND `pathname !== "/onboarding"` AND `pathname !== "/profile"` → `redirect("/onboarding")` (enforces `PROJECT_CONTEXT.md`: verified students must complete academic profiles before the rest of the site).
3. Active authenticated complete-profile student visiting `/login`, `/register`, `/onboarding` → `redirect("/dashboard")`.
4. Otherwise: render `<AppShell initialProfile={profile}>{children}</AppShell>`.

### Role-Based Route Guards (`MOD1`, `ADM2`)
For `/moderator` (and sub-paths): if `!profile?.roles?.includes("moderator") && !profile?.roles?.includes("administrator")` → `redirect("/dashboard")`.

For `/admin` (and sub-paths): if `!profile?.roles?.includes("administrator")` → `redirect("/dashboard")`.

These are secondary to `frontend/src/middleware.ts` which performs the same checks at the edge.

## DB Tables / Columns Touched
None directly. Reads session cookies and calls `GET /api/v1/me/profile` → `services/identity-catalogue` → `public.profiles`, `public.user_roles`, `public.moderator_scopes`, `auth.users`.

## Error Handling
- `supabase.auth.getSession()` failure (cookie parse error, missing env vars) → `redirect("/login")`.
- `api.profile.getMe()` returning `ApiError` `401` → `redirect("/login")`.
- `api.profile.getMe()` returning `ApiError` `403 profile_incomplete` → `redirect("/onboarding")`.
- Transient `5xx` or network timeout from `api.profile.getMe()` (bounded by an optional `AbortSignal.timeout(3000)`) → allow through to child pages rather than causing an infinite loop; individual pages enforce their own auth guards and show error banners.
- Missing `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` at build/runtime → `createServerSupabase()` throws; layout logs the error and redirects to `/login`.

## Config / Env Vars
- `NEXT_PUBLIC_SUPABASE_URL` — via `frontend/src/lib/supabase/server.ts`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — via `frontend/src/lib/supabase/server.ts`
- `NEXT_PUBLIC_API_URL` / `INTERNAL_API_URL` — via `frontend/src/lib/api/client.ts`

## Test Notes
Integration tests (`src/app/(app)/layout.test.tsx` via Vitest + `@testing-library/react` with mocked `createServerSupabase`, `api.profile.getMe`, and Next.js `redirect`):
- Unauthenticated session (no cookie) → calls `redirect("/login?next=...")`.
- Session with `email_confirmed_at == null` → calls `redirect("/login?verify=1")`.
- Verified session with incomplete profile (`is_profile_complete: false`) requesting `/dashboard` → calls `redirect("/onboarding")`.
- Verified, complete, suspended profile requesting `/search` → calls `redirect("/profile?suspended=1")`; requesting `/profile` → renders `<AppShell>` with the profile.
- Active student requesting `/moderator` without `"moderator"` role → calls `redirect("/dashboard")`.
- Active student requesting `/admin` without `"administrator"` role → calls `redirect("/dashboard")`.
- Transient `503` from `api.profile.getMe()` → renders `<AppShell initialProfile={null}>{children}</AppShell>` without crashing.
- `<AppShell>` renders child page content (`{children}`) when all checks pass.
