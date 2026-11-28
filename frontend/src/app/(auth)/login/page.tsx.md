# `frontend/src/app/(auth)/login/page.tsx`

## Purpose
Student sign-in and password-recovery page served at `/login` (`AUTH2`, `AUTH3`, `AUTH4`, `PROF1`, `SEC4`, `SEC7`). Authenticates students via Supabase Auth (`supabase.auth.signInWithPassword`), verifies email confirmation and profile/suspension status against `GET /api/v1/me/profile`, routes users seamlessly to `/verify`, `/onboarding`, `/profile?suspended=1`, or `/dashboard` (or a sanitized `?next=` return path), and offers self-service password reset without exposing account existence or sensitive tokens.

**Architectural & Contradiction Reconciliation**:
- **Route-group path (`/login`, NOT `/auth/login`)**: `(auth)` is a Next.js App Router route group omitted from URLs, so this page serves `/login` (matching `frontend/src/middleware.ts`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/app/(auth)/verify/page.tsx`, and `frontend/src/app/onboarding/page.tsx`, superseding `/auth/login` in legacy `frontend/middleware.ts` and `(app)/layout.tsx`).
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Post-login routing checks verification, suspension, and onboarding (`AUTH4`, `PROF1`, `PROJECT_CONTEXT.md`)**: Never blindly executes `router.push('/dashboard')`. Instead verifies `email_confirmed_at` (routing unverified accounts to `/verify` with `sessionStorage` email handoff matching `(auth)/verify/page.tsx.md`), then calls `api.profile.getMe()` to route suspended accounts to `/profile?suspended=1`, incomplete profiles to `/onboarding`, and active students to a sanitized `?next=` path (default `/dashboard`).
  2. **Uses canonical `@/lib/supabase/client` + `@/lib/api/client` (`SEC3`, `SEC6`)**: Uses `supabase.auth.signInWithPassword` and `api.profile.getMe` directly (aligned with `(auth)/verify/page.tsx.md` and `onboarding/page.tsx.md`), avoiding the stale `hooks/useAuth.ts` stub.
  3. **Domain hint reflects admin-managed domains (`AUTH1`, `20261125000100`)**: Uses a neutral institutional placeholder (`e.g. name@seecs.edu.pk`) and explains that approved NUST email domains are admin-managed (`allowed_email_domains`), rather than implying only `@seecs.edu.pk` exists.
  4. **Self-contained `"Forgot password?"` reset & Next.js 15 `<Suspense>` boundary**: Wraps `useSearchParams()` in `<Suspense>` and implements an inline password-reset mode using `supabase.auth.resetPasswordForEmail` with neutral feedback (`SEC7`), avoiding broken links to an unimplemented `/forgot-password` route.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, ArrowRight, CheckCircle2, KeyRound, Loader2, LogIn, MailCheck } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import { supabase } from "@/lib/supabase/client"`

## Exports
```tsx
export default function LoginPage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers:
```tsx
function LoginPageContent(): React.JSX.Element;
```
```ts
const VERIFICATION_EMAIL_STORAGE_KEY = "nustverse_pending_verify_email";

function sanitizeNextPath(raw: string | null): string;
function isBasicEmail(value: string): boolean;
function buildAuthCallbackUrl(origin: string, nextPath: string): string;
function mapSupabaseSignInError(message: string, status?: number): {
  kind: "unverified" | "rate_limited" | "credentials" | "generic";
  message: string;
};
```

## Connections to Other Files
- Uses `supabase` (`@supabase/ssr` browser client) from `frontend/src/lib/supabase/client.ts` (`auth.signInWithPassword`, `auth.getUser`, `auth.resetPasswordForEmail`).
- Uses `api.profile.getMe` and `ApiError` from `frontend/src/lib/api/client.ts` (calling `services/identity-catalogue/internal/handler/profile.go`).
- Coordinates redirect/session state with `frontend/src/middleware.ts` (which redirects unauthenticated users to `/login?next=...` and unverified users to `/login?verify=1`).
- Shares `VERIFICATION_EMAIL_STORAGE_KEY` (`"nustverse_pending_verify_email"`) with `frontend/src/app/(auth)/verify/page.tsx`.
- Links to `/register` (`frontend/src/app/(auth)/register/page.tsx`), `/verify` (`frontend/src/app/(auth)/verify/page.tsx`), and `/` (`frontend/src/app/page.tsx`).
- Navigates authenticated users to `/onboarding` (`frontend/src/app/onboarding/page.tsx`), `/profile?suspended=1` (`frontend/src/app/profile/page.tsx`), or `/dashboard` (`frontend/src/app/dashboard/page.tsx`) / sanitized `next`.

## Endpoints / Logic Owned
- **Query Param & Session Bootstrap**:
  - Wraps `LoginPageContent` in `<Suspense>` so `useSearchParams()` reads `?next=`, `?verify=1`, and `?error=` safely in Next.js 15.
  - Displays a verification reminder banner with `<Link href="/verify">` when `?verify=1` is present, or a callback expiry notice when `?error=` indicates an expired/invalid confirmation or reset link.
  - On mount, checks `supabase.auth.getUser()`: if an already-verified session exists, invokes `resolvePostLoginRoute()` and redirects immediately out of `/login`.
- **Sign-In Form & Submission (`AUTH2`, `AUTH3`, `AUTH4`, `PROF1`)**:
  - Controlled inputs:
    - `email`: `type="email"`, `autoComplete="email"`, placeholder `"student@seecs.edu.pk"`, trimmed and lowercased on submit.
    - `password`: `type="password"`, `autoComplete="current-password"` (show/hide toggle optional; never stored in `localStorage` or logs).
  - Client-side guard: checks `isBasicEmail(trimmedEmail)` and non-empty `password` before calling Supabase.
  - Calls `const { data, error } = await supabase.auth.signInWithPassword({ email: trimmedEmail, password })`.
  - **Unverified Account Handoff (`AUTH3`)**:
    - If GoTrue returns `"Email not confirmed"` OR `data.user && !data.user.email_confirmed_at`: stores `trimmedEmail` in `sessionStorage.setItem(VERIFICATION_EMAIL_STORAGE_KEY, trimmedEmail)` and navigates via `router.replace("/verify")` (or displays inline `"Verify your email"` CTA linking to `/verify`).
  - **Authenticated Post-Login Routing**:
    - Calls `const profile = await api.profile.getMe()`:
      - `profile.is_suspended` -> `router.replace("/profile?suspended=1")`
      - `!profile.is_profile_complete` -> `router.replace("/onboarding")`
      - Otherwise -> calls `router.refresh()` (so Next.js server components/middleware receive the updated `@supabase/ssr` cookies) and `router.replace(sanitizeNextPath(searchParams.get("next")))`.
- **Inline Password Reset Flow (`AUTH2`, `SEC7`)**:
  - Clicking `"Forgot password?"` toggles `resetMode = true` (pre-filling `email`).
  - Submitting calls `supabase.auth.resetPasswordForEmail(trimmedEmail, { redirectTo: buildAuthCallbackUrl(window.location.origin, "/profile") })`.
  - Always displays a neutral confirmation message (`"If an account exists for that email, a password reset link has been sent."`) so account existence cannot be enumerated (`SEC7`).
- **Open-Redirect Protection (`sanitizeNextPath`)**:
  - Permits only relative paths starting with a single `/` and NOT starting with `//` or `/\`, falling back to `"/dashboard"` for values such as `"https://evil.com"` or `"//evil.com"`.
- **Navigation Links**:
  - `"Forgot password?"` / `"Back to sign in"` mode toggle.
  - `"Don't have an account? Sign up"` -> `<Link href="/register">`.

## DB Tables & Columns Touched
None directly from the browser; interacts with:
- Supabase GoTrue (`auth.users`: `id`, `email`, `encrypted_password`, `email_confirmed_at`)
- `GET /api/v1/me/profile` (`public.profiles`, `public.user_roles`, `public.moderator_scopes` inside `services/identity-catalogue`).

## Error Handling
- Invalid email format or blank password -> inline field validation without firing a network request.
- Supabase `"Invalid login credentials"` -> neutral inline alert (`"Invalid email or password."`) without revealing whether the email exists (`SEC7`).
- Supabase `429` / rate limit (`SEC4` Kong 5 req/min/IP or GoTrue throttle) -> `"Too many sign-in attempts. Please wait a minute and try again."`
- `api.profile.getMe()` throws `ApiError` `403 email_not_verified` -> stores `trimmedEmail` in `sessionStorage` and redirects to `/verify`.
- `api.profile.getMe()` throws `ApiError` `403 profile_incomplete` -> redirects to `/onboarding`.
- `api.profile.getMe()` throws `ApiError` `403 account_suspended` -> redirects to `/profile?suspended=1`.
- Transient network/upstream `5xx` during `getMe()` -> still refreshes router and navigates to `sanitizeNextPath(next)` (where `middleware.ts` / `AppShell` retry profile load) or shows an inline retry alert rather than leaving a valid session stuck.

## Config / Env Vars
- `NEXT_PUBLIC_SUPABASE_URL` (via `frontend/src/lib/supabase/client.ts`)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (via `frontend/src/lib/supabase/client.ts`)
- `NEXT_PUBLIC_API_URL` (via `frontend/src/lib/api/client.ts`)

## Test Notes
- Component tests (`src/app/(auth)/login/page.test.tsx` via Vitest + `@testing-library/react` with mocked `supabase`, `api.profile.getMe`, `sessionStorage`, and `next/navigation`):
  - Renders email, password, `"Forgot password?"` trigger, and `<Link href="/register">`.
  - Rejects empty password or invalid email client-side without invoking `supabase.auth.signInWithPassword`.
  - Successful sign-in with `is_profile_complete: false` redirects to `/onboarding`; with `is_suspended: true` redirects to `/profile?suspended=1`; with active profile and `?next=/search%3Fq%3DCS330` calls `router.refresh()` and navigates to `/search?q=CS330`.
  - Rejects open-redirect `?next=//evil.com` and `?next=https://evil.com`, falling back to `/dashboard`.
  - Unconfirmed email (`"Email not confirmed"`) stores email in `sessionStorage` and redirects to `/verify`.
  - Rate-limit `429` response displays cooldown message; `"Forgot password?"` invokes `resetPasswordForEmail` and displays neutral confirmation.
