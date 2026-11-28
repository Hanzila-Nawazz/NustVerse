# `frontend/src/middleware.ts`

## Purpose
Canonical Next.js 15 App Router request middleware enforcing Supabase session cookie refresh, guest access restriction, email verification, mandatory academic onboarding, suspension containment, and role-based route gating before protected pages render (`AUTH3`, `AUTH4`, `PROF1`, `MOD1`, `ADM2`, `PROJECT_CONTEXT.md`). Acts as a UX/navigation guard synchronized with `@supabase/ssr` cookies and `GET /api/v1/me/profile`; authoritative authorization remains enforced server-side by Kong (`infra/kong/kong.yml`) and the Go microservices (`services/pkg/middleware/auth.go`).

**Architectural & Contradiction Reconciliation**:
- **Canonical location (`frontend/src/middleware.ts`)**: Placed inside `src/` alongside `src/app/` and `src/lib/` per `blueprint/CHECKLIST.md` (`frontend/package.json.md`), superseding the earlier root-level `frontend/middleware.ts` draft and legacy `/(app)/` route-group paths.
- **Fixes `/verify` & `/auth/callback` redirect loop (`(auth)/verify/page.tsx.md`, `(auth)/register/page.tsx.md`, `(auth)/login/page.tsx.md`)**: Next.js App Router omits `(auth)` from URLs, so `src/app/(auth)/verify/page.tsx` resolves to `/verify`. `isPublicAuthPath` MUST include `"/verify"` and `"/auth/callback"` (in addition to `"/login"` and `"/register"`), and the unverified-email branch (`!user.email_confirmed_at`) MUST allow `"/verify"`, `"/login"`, `"/register"`, and `"/auth/callback"` so newly registered unconfirmed users (`session === null`) and authenticated unverified users (`email_confirmed_at == null`) are never trapped in a `307` redirect loop.
- **Explicit `/api/*` passthrough**: Passes `/api/*` requests straight through without issuing HTML `307` login redirects so proxy/API handlers enforce JSON `401`/`403` contracts cleanly.

## Imports
- `import { createServerClient } from "@supabase/ssr"`
- `import { NextResponse, type NextRequest } from "next/server"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import type { MyProfile } from "@/lib/api/types"`

## Exports
```ts
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};

export async function middleware(request: NextRequest): Promise<NextResponse>;
```

Internal helpers:
```ts
function isPublicAuthPath(pathname: string): boolean;
function isLandingPath(pathname: string): boolean;
function isPrivilegedPath(pathname: string): boolean;
function sanitizeNextPath(raw: string | null): string;
function redirectWithCookies(
  request: NextRequest,
  targetPath: string,
  baseResponse: NextResponse
): NextResponse;
async function fetchProfileSafely(accessToken: string): Promise<{
  profile: MyProfile | null;
  unauthorized: boolean;
}>;
```

## Connections to Other Files
- Uses `@supabase/ssr` (`createServerClient`) declared in `frontend/package.json` and shares cookie naming with `frontend/src/lib/supabase/client.ts` and `frontend/src/lib/supabase/server.ts`.
- Calls `api.profile.getMe({ accessToken, cache: "no-store" })` from `frontend/src/lib/api/client.ts` (routed to `services/identity-catalogue/internal/handler/profile.go` via Kong `INTERNAL_API_URL` or `NEXT_PUBLIC_API_URL`).
- Consumes `MyProfile` type from `frontend/src/lib/api/types.ts`.
- Coordinates navigation and account-state guards across all App Router pages and `frontend/src/components/layout/AppShell.tsx`:
  - Landing: `/` (`frontend/src/app/page.tsx`)
  - Auth & Verification: `/login` (`src/app/(auth)/login/page.tsx`), `/register` (`src/app/(auth)/register/page.tsx`), `/verify` (`src/app/(auth)/verify/page.tsx`), `/auth/callback`
  - Onboarding: `/onboarding` (`src/app/onboarding/page.tsx`)
  - Active Student: `/dashboard`, `/search`, `/resources/[id]`, `/contribute`, `/profile`, `/users/[id]`, `/notifications`
  - Privileged: `/moderator`, `/admin`

## Endpoints / Logic Owned
*(Next.js middleware — exposes no HTTP API routes; intercepts matched page requests and returns `NextResponse.next()` or `307` redirects.)*

- **Supabase Session Cookie Refresh (`@supabase/ssr`)**:
  - Creates a `NextResponse.next({ request })` carrier and wires `cookies.getAll` / `cookies.setAll` on `createServerClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY)`.
  - Calls `supabase.auth.getUser()` (authoritative GoTrue verification; never trusts unverified cookie JWTs alone) and then `supabase.auth.getSession()` to obtain the refreshed `access_token` for `GET /api/v1/me/profile`.
  - Copies all refreshed `Set-Cookie` headers onto redirect responses via `redirectWithCookies` so token rotations persist across redirects.
- **Route Access Decision Tree**:
  - **Early passthrough**: if `pathname.startsWith("/api/")`, return `supabaseResponse` immediately.
  1. **Unauthenticated (`!user` or `!session?.access_token`)**:
     - If `isLandingPath(pathname)` (`pathname === "/"`) or `isPublicAuthPath(pathname)` (`"/login"`, `"/register"`, `"/verify"`, `"/auth/callback"`): allow through (`supabaseResponse`).
     - Otherwise: redirect `307` to `/login?next=<encodeURIComponent(pathname + search)>` (`PROJECT_CONTEXT.md`: guests cannot browse resources).
  2. **Authenticated but Unverified Email (`!user.email_confirmed_at`)**:
     - If `isPublicAuthPath(pathname)` (`"/login"`, `"/register"`, `"/verify"`, `"/auth/callback"`): allow through (`supabaseResponse`) so the user can view verification status or trigger `supabase.auth.resend` on `/verify`.
     - Otherwise: redirect `307` to `/login?verify=1`.
  3. **Authenticated & Email Verified — Live Profile Check (`GET /api/v1/me/profile`)**:
     - Calls `fetchProfileSafely(session.access_token)` bounded by `AbortSignal.timeout(3000)`.
     - If `unauthorized === true` (`401`): redirect `307` to `/login?next=...` (revoked/invalid token).
     - **If `profile?.is_suspended === true`**:
       - Allow `/profile` (so the student sees `suspension_reason` and can submit/track `"account_issue"` appeals per `services/identity-catalogue/internal/router/router.go`) and `/login` (sign out / switch account).
       - Redirect all other routes (`/`, `/register`, `/verify`, `/onboarding`, `/dashboard`, `/search`, `/resources/*`, `/contribute`, `/users/*`, `/notifications`, `/moderator`, `/admin`) `307` to `/profile?suspended=1`.
     - **If `profile && !profile.is_profile_complete` (or `!profile.has_profile`)**:
       - Allow `/onboarding` and `/profile` (aligning with `AppShell.tsx`).
       - Redirect `/`, `/login`, `/register`, `/verify`, `/dashboard`, `/search`, `/resources/*`, `/contribute`, `/users/*`, `/notifications`, `/moderator`, `/admin` `307` to `/onboarding` (`PROJECT_CONTEXT.md`: verified students must complete academic profile before using the rest of the site).
     - **If `profile?.is_profile_complete && !profile.is_suspended` (Active Student)**:
       - Visiting `/login`, `/register`, `/verify`, or `/onboarding`: redirect `307` to `sanitizeNextPath(searchParams.get("next"))` (default `"/dashboard"`).
       - Visiting `/moderator` (exact or `/moderator/*`) without `"moderator"` or `"administrator"` in `profile.roles`: redirect `307` to `/dashboard`.
       - Visiting `/admin` (exact or `/admin/*`) without `"administrator"` in `profile.roles`: redirect `307` to `/dashboard`.
       - All other active student routes and `/` proceed normally (`supabaseResponse`).
- **Open-Redirect Prevention (`sanitizeNextPath`)**:
  - Accepts only relative paths starting with a single `/` and NOT starting with `//` or `/\`, stripping control characters and falling back to `"/dashboard"` otherwise.

## DB Tables & Columns Touched
- None directly; reads Supabase Auth session via GoTrue (`/auth/v1/user`) and live profile/role/suspension state via `GET /api/v1/me/profile` (`auth.users`, `public.profiles`, `public.profile_directory`, `public.user_roles`, `public.moderator_scopes` inside `identity-catalogue`).

## Error Handling
- Missing `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`: logs a structured error and redirects non-public/protected routes to `/login` cleanly instead of throwing an unhandled Edge Runtime `500`.
- `supabase.auth.getUser()` network error or invalid/expired token: treats `user` as `null` and redirects protected routes to `/login` (fail-safe).
- `api.profile.getMe` returns `ApiError` `401 unauthorized`: treats session as invalid/revoked and redirects to `/login`.
- `api.profile.getMe` fails due to transient Kong/upstream timeout (`AbortError` or `5xx`):
  - **Fail closed** on privileged routes (`/moderator*`, `/admin*`): redirect `307` to `/dashboard` so role-gated consoles never render without verified roles.
  - On non-privileged routes, pass through `supabaseResponse` so the page/API boundary (`AppShell` + Kong + Go `RequireCompleteProfile`) enforces `403 profile_incomplete` / `403 account_suspended` without creating an infinite redirect loop.

## Config / Env Vars
- `NEXT_PUBLIC_SUPABASE_URL` (required — Supabase REST URL)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (required — Edge-safe public anon key)
- `INTERNAL_API_URL` (preferred server-side Docker/K8s Kong base URL, e.g. `http://kong:8000`)
- `NEXT_PUBLIC_API_URL` (fallback API base URL via `resolveApiBaseUrl()` in `frontend/src/lib/api/client.ts`)

## Test Notes
- Unit tests (`src/middleware.test.ts` via Vitest with mocked `NextRequest`, `@supabase/ssr`, and `api.profile.getMe`):
  - Unauthenticated request to `/search` or `/resources/123` redirects `307` to `/login?next=...`, while `/`, `/login`, `/register`, `/verify`, `/auth/callback`, and `/api/healthz` pass through.
  - Authenticated user with `email_confirmed_at == null` passes `/verify` and `/auth/callback`, and redirects `/dashboard` to `/login?verify=1` (no redirect loop on `/verify`).
  - Verified user with `is_profile_complete == false` requesting `/search` or `/` redirects to `/onboarding`, while `/onboarding` and `/profile` pass through.
  - Suspended user (`is_suspended == true`, even if `is_profile_complete == false`) requesting `/contribute`, `/onboarding`, or `/dashboard` redirects to `/profile?suspended=1`, while `/profile` passes through.
  - Active `student` requesting `/moderator` or `/admin` redirects to `/dashboard`; `moderator` passes `/moderator` and is blocked from `/admin`; `administrator` passes both.
  - Transient `5xx`/`AbortError` from `api.profile.getMe` fails closed on `/admin` and `/moderator` (redirects to `/dashboard`) while allowing `/dashboard` to reach `AppShell`.
  - `sanitizeNextPath("//evil.com")`, `sanitizeNextPath("/\\evil.com")`, and `sanitizeNextPath("https://evil.com")` return `"/dashboard"`.
  - Refreshed Supabase cookies set in `cookies.setAll` are preserved on `307` redirect `NextResponse` headers.
