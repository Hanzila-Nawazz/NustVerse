# `frontend/src/hooks/useAuth.ts`

## Purpose
Optional client-side React hook providing reactive Supabase Auth session/user state and standardized `signIn`, `signUp`, `signOut`, and `resendVerification` helpers (`AUTH1-4`, `SEC3`, `SEC7`). Wraps the singleton `@supabase/ssr` browser client and session helpers in `frontend/src/lib/supabase/client.ts` so client components can inspect authentication state or trigger auth actions safely without duplicating GoTrue listeners or stale routes.

**Architectural & Contradiction Reconciliation**:
- **Role in the Frontend Architecture (`layout.tsx.md`, `AppShell.tsx.md`, `middleware.ts.md`)**:
  - `RootLayout` (`frontend/src/app/layout.tsx`) intentionally does **not** mount a global `AuthProvider` context around public/SSR routes; edge route gating and cookie refresh live in `frontend/src/middleware.ts`, authenticated pages hydrate `MyProfile` + `subscribeAuthState` in `frontend/src/components/layout/AppShell.tsx`, and `(auth)/login`, `(auth)/register`, and `(auth)/verify` use `@/lib/supabase/client` + `api.profile.getMe` directly for page-specific error mapping. `useAuth` is a standalone convenience hook (no global React Context provider required).
- **Fixes 5 contradictions from the earlier thin stub**:
  1. **Fixes stale `emailRedirectTo: /auth/verify` (`(auth)/register/page.tsx.md`, `(auth)/verify/page.tsx.md`)**: Canonical App Router path is `/verify` (not `/auth/verify`), and confirmation emails redirect to `${window.location.origin}/auth/callback?next=/onboarding` so Supabase exchanges the auth code and routes newly confirmed students straight to onboarding.
  2. **Fixes `signOut` redirect target (`/` -> `/login`, `AppShell.tsx.md`, `client.ts.md`)**: Uses `signOutSession()` from `frontend/src/lib/supabase/client.ts` and navigates to `/login` (with optional `redirectTo` parameter defaulting to `"/login"`), matching `AppShell` and `middleware.ts` (`AUTH4`: guests cannot browse resources).
  3. **Clarifies server-side `AUTH1` email domain enforcement (`auth_hook.go.md`, `hosted-deployment.md`)**: Domain allowlist enforcement happens when Supabase GoTrue invokes `identity-catalogue`'s internal webhook `POST /internal/auth/hooks/before-user-created` (`services/identity-catalogue/internal/handler/auth_hook.go` -> `app_private.is_allowed_registration_email` against `public.allowed_email_domains`), NOT via a client-to-Go registration proxy.
  4. **Validates user via `getUser()` + `getSession()` & tracks `isEmailVerified`**: Calls `supabase.auth.getUser()` alongside `supabase.auth.getSession()` on mount (mirroring `middleware.ts` and `(auth)/verify/page.tsx` so tampered/stale session cookies are detected), normalizes email (`trim().toLowerCase()`), and writes `VERIFICATION_EMAIL_STORAGE_KEY` (`"nustverse_pending_verify_email"`) into `sessionStorage` on `signUp` or unconfirmed `signIn`.
  5. **Exposes `accessToken` & `resendVerification` and cleans up `subscribeAuthState` (`client.ts.md`)**: Subscribes via `subscribeAuthState` and returns the unsubscribe handle in `useEffect` cleanup; prevents overlapping actions and never exposes raw passwords or service keys.

## Imports
- `"use client"` directive at top of file.
- `import { useCallback, useEffect, useState } from "react"`
- `import { useRouter } from "next/navigation"`
- `import type { Session, User } from "@supabase/supabase-js"`
- `import { signOutSession, subscribeAuthState, supabase, VERIFICATION_EMAIL_STORAGE_KEY } from "@/lib/supabase/client"`

## Exports
```ts
export interface SignInResult {
  session: Session | null;
  user: User | null;
  emailVerified: boolean;
}

export interface AuthState {
  session: Session | null;
  user: User | null;
  accessToken: string | null;
  isEmailVerified: boolean;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<SignInResult>;
  signUp: (email: string, password: string) => Promise<{ user: User | null; needsVerification: boolean }>;
  signOut: (redirectTo?: string) => Promise<void>;
  resendVerification: (email: string) => Promise<void>;
}

export function useAuth(): AuthState;
```

Internal helpers:
```ts
function normalizeEmail(email: string): string;
function buildAuthCallbackUrl(origin: string, nextPath?: string): string;
function persistPendingVerifyEmail(email: string): void;
```

## Connections to Other Files
- Uses `supabase`, `signOutSession`, `subscribeAuthState`, and `VERIFICATION_EMAIL_STORAGE_KEY` from `frontend/src/lib/supabase/client.ts`.
- Coordinates with auth pages in `frontend/src/app/(auth)/login/page.tsx`, `frontend/src/app/(auth)/register/page.tsx`, and `frontend/src/app/(auth)/verify/page.tsx` (sharing `VERIFICATION_EMAIL_STORAGE_KEY` and `${origin}/auth/callback?next=/onboarding`).
- Legacy `blueprint/frontend/src/components/layout/Navbar.tsx.md` referenced `useAuth`; canonical navigation chrome in `frontend/src/components/layout/AppShell.tsx` uses `subscribeAuthState`, `signOutSession`, and `api.profile.getMe()` directly.
- Authorization and profile completeness continue to be enforced at the edge by `frontend/src/middleware.ts` and server-side by `services/pkg/middleware/auth.go` (`AUTH4`, `PROF1`, `SEC3`).

## Endpoints / Logic Owned
- **Mount & Reactive Session Sync (`useEffect`)**:
  - Initializes `{ session: null, user: null, loading: true }`.
  - On mount (guarded by `active = true` cancellation flag):
    - Fetches `const [{ data: sessionData }, { data: userData, error: userErr }] = await Promise.all([supabase.auth.getSession(), supabase.auth.getUser()])`.
    - If `userErr || !userData.user`, clears local `session` and `user` to `null` (prevents stale cookie state); otherwise sets verified `userData.user` and `sessionData.session`.
    - Sets `loading = false`.
  - Registers `const unsubscribe = subscribeAuthState((event, nextSession) => { ... })`:
    - Updates `session = nextSession` and `user = nextSession?.user ?? null`, setting `loading = false`.
    - On `SIGNED_IN` with `nextSession?.user?.email_confirmed_at`, clears `VERIFICATION_EMAIL_STORAGE_KEY` from `sessionStorage` and calls `router.refresh()` when needed so Next.js middleware sees updated cookies.
    - Returns `unsubscribe` in `useEffect` cleanup.
- **`signIn(email, password)` (`AUTH2`, `AUTH3`, `AUTH4`)**:
  - Normalizes `trimmed = normalizeEmail(email)`.
  - Calls `const { data, error } = await supabase.auth.signInWithPassword({ email: trimmed, password })`.
  - If `error` indicates `"Email not confirmed"`, persists `trimmed` under `VERIFICATION_EMAIL_STORAGE_KEY` before rethrowing `error`.
  - Otherwise inspects `emailVerified = Boolean(data.user?.email_confirmed_at)`; if unverified, stores `VERIFICATION_EMAIL_STORAGE_KEY` and returns `{ session: data.session, user: data.user, emailVerified }`.
  - Note: caller routes verified users using `api.profile.getMe()` (`/onboarding`, `/profile?suspended=1`, or `/dashboard`) rather than blindly jumping to `/dashboard`.
- **`signUp(email, password)` (`AUTH1`, `AUTH2`, `AUTH3`)**:
  - Normalizes `trimmed = normalizeEmail(email)`.
  - Builds `emailRedirectTo: buildAuthCallbackUrl(window.location.origin, "/onboarding")` (`${origin}/auth/callback?next=/onboarding`).
  - Calls `const { data, error } = await supabase.auth.signUp({ email: trimmed, password, options: { emailRedirectTo } })`.
  - On success: calls `persistPendingVerifyEmail(trimmed)` (`sessionStorage.setItem(VERIFICATION_EMAIL_STORAGE_KEY, trimmed)`) and returns `{ user: data.user, needsVerification: !data.session || !data.user?.email_confirmed_at }`.
- **`resendVerification(email)` (`AUTH3`)**:
  - Calls `supabase.auth.resend({ type: "signup", email: normalizeEmail(email), options: { emailRedirectTo: buildAuthCallbackUrl(window.location.origin, "/onboarding") } })` and throws `error` on failure.
- **`signOut(redirectTo = "/login")`**:
  - Awaits `signOutSession()`, clears local `session`/`user` state, calls `router.replace(redirectTo)` and `router.refresh()`.

## DB Tables & Columns Touched
- None directly from the browser; interacts exclusively with Supabase GoTrue (`/auth/v1/*`, backed by `auth.users`), which enforces allowed institutional email domains (`public.allowed_email_domains`) via `services/identity-catalogue` Before User Created webhook (`POST /internal/auth/hooks/before-user-created`).

## Error Handling
- `signIn`, `signUp`, and `resendVerification` throw Supabase `AuthError` on rejected domain (`403` from Before User Created hook), invalid credentials, or `429` rate limits so calling forms can render neutral, non-enumerating messages (`SEC7`).
- `getSession()` / `getUser()` mount errors fail closed to `{ session: null, user: null, loading: false }` rather than throwing unhandled rejections during render.
- `sessionStorage` access in `persistPendingVerifyEmail` is wrapped in `try/catch` to handle restricted browser storage modes gracefully.
- `signOutSession()` swallows transient GoTrue errors so local UI state always clears and navigates to `/login`.

## Config / Env Vars
- None directly; inherits `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` via `frontend/src/lib/supabase/client.ts`.

## Test Notes
- Hook unit tests (`src/hooks/useAuth.test.tsx` via Vitest + `@testing-library/react` `renderHook` with mocked `@/lib/supabase/client` and `next/navigation`):
  - Mount calls `getSession()` and `getUser()`, sets `loading: false`, subscribes via `subscribeAuthState`, and calls the returned `unsubscribe` on unmount.
  - If `getUser()` returns an error while `getSession()` returns stale data, state resolves cleanly to `user: null, session: null`.
  - `signUp("Student@SEECS.EDU.PK", "pass1234")` lowercases email, passes `emailRedirectTo: "<origin>/auth/callback?next=/onboarding"` (NOT `/auth/verify`), and writes `VERIFICATION_EMAIL_STORAGE_KEY` to `sessionStorage`.
  - `signOut()` calls `signOutSession()` and navigates via `router.replace("/login")` (NOT `/`).
  - `signIn()` with `"Email not confirmed"` error persists email in `sessionStorage` and rethrows cleanly.
