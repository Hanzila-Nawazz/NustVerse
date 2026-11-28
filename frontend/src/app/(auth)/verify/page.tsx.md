# `frontend/src/app/(auth)/verify/page.tsx`

## Purpose
Post-registration email verification holding and resend page served at `/verify` (`AUTH1`, `AUTH3`, `AUTH4`, `SEC7`, `PROJECT_CONTEXT.md`). Explains the 24-hour Supabase Auth verification link policy (`AUTH3`), allows the student to trigger a rate-limited verification resend via `supabase.auth.resend`, detects when verification completes to route the student seamlessly into `/onboarding` (or `/dashboard`), and keeps guest/unverified students out of protected pages.

**Route-Group & Sibling Alignment Note**:
- Because `(auth)` is a Next.js App Router route group, this file resolves to **`/verify`** (not `/auth/verify` as written in the earlier thin stubs for `(auth)/register/page.tsx` and `hooks/useAuth.ts`). `frontend/src/middleware.ts` should treat `/verify` as an allowed public/unverified-auth path alongside `/login` and `/register` so unconfirmed signups (where `session === null`) and authenticated-but-unverified users (`email_confirmed_at == null`) are not trapped in a redirect loop.

## Imports
- `"use client"` directive at top of file.
- `import { Suspense, useEffect, useState, type FormEvent } from "react"`
- `import Link from "next/link"`
- `import { useRouter, useSearchParams } from "next/navigation"`
- `import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, MailCheck, RefreshCw } from "lucide-react"`
- `import { api, ApiError } from "@/lib/api/client"`
- `import { supabase } from "@/lib/supabase/client"`

## Exported Structs, Interfaces & Functions
```tsx
export default function VerifyEmailPage(): React.JSX.Element;
```

Internal subcomponents, constants & helpers (wrapped in `<Suspense>` for Next.js 15 `useSearchParams()`):
```tsx
function VerifyEmailContent(): React.JSX.Element;
```
```ts
const RESEND_COOLDOWN_SECONDS = 60;
const VERIFICATION_EMAIL_STORAGE_KEY = "nustverse_pending_verify_email";

function resolveInitialEmail(searchParams: URLSearchParams, sessionEmail?: string | null): string;
function buildEmailRedirectUrl(origin: string): string;
function isBasicEmail(email: string): boolean;
```

## Connections to Other Files
- Uses `supabase` (`@supabase/ssr` browser client) from `frontend/src/lib/supabase/client.ts` for `auth.getUser()`, `auth.onAuthStateChange()`, and `auth.resend({ type: "signup", ... })`.
- Uses `api.profile.getMe` and `ApiError` from `frontend/src/lib/api/client.ts` to determine whether a newly verified user should go to `/onboarding` (`!profile.is_profile_complete`) or `/dashboard`.
- Reached from `frontend/src/app/(auth)/register/page.tsx` immediately after `signUp` and from `frontend/src/middleware.ts` / `frontend/src/app/(auth)/login/page.tsx` when an account has `email_confirmed_at == null`.
- Navigates forward to `/onboarding` (`frontend/src/app/onboarding/page.tsx`), `/dashboard` (`frontend/src/app/dashboard/page.tsx`), `/login` (`frontend/src/app/(auth)/login/page.tsx`), or `/register` (`frontend/src/app/(auth)/register/page.tsx`).

## Endpoints / Logic Owned
- **Email Resolution & Privacy (`SEC7`)**:
  - Avoids putting raw student emails in long-lived server URLs when possible: prefers reading `sessionStorage.getItem("nustverse_pending_verify_email")` (set by `/register` or `/login` on unverified error) or `supabase.auth.getUser()` (`user?.email`), falling back to an optional `?email=` query parameter only if pre-supplied, or an editable email input if none is present (essential because Supabase GoTrue returns `session: null` on unconfirmed signup, and `supabase.auth.resend` requires `email`).
- **Auto-Detection of Verification Completion (`AUTH3`, `AUTH4`)**:
  - On mount, checks `supabase.auth.getUser()`. If `user?.email_confirmed_at` is already populated:
    - Calls `api.profile.getMe()`; redirects `router.replace("/onboarding")` if `!profile.is_profile_complete`, `router.replace("/profile?suspended=1")` if `profile.is_suspended`, or `router.replace("/dashboard")` otherwise.
  - Subscribes to `supabase.auth.onAuthStateChange`: when `SIGNED_IN` / `USER_UPDATED` arrives with `email_confirmed_at != null` (e.g. user clicked the verification link in another tab), clears `VERIFICATION_EMAIL_STORAGE_KEY` and performs the same `/onboarding` vs `/dashboard` redirect.
  - Provides a manual `"I've verified my email"` check button calling `supabase.auth.getUser()` for students who verified on a mobile device or separate browser.
- **Rate-Limited Verification Resend (`AUTH3`)**:
  - Renders `"Check your NUST email for a verification link. The link expires in 24 hours."` and spam-folder guidance.
  - On `"Resend verification email"` submit:
    - Validates `isBasicEmail(trimmedEmail)`.
    - Calls:
      ```ts
      await supabase.auth.resend({
        type: "signup",
        email: trimmedEmail,
        options: { emailRedirectTo: buildEmailRedirectUrl(window.location.origin) }, // `${origin}/auth/callback?next=/onboarding`
      });
      ```
    - Starts a `60s` countdown (`RESEND_COOLDOWN_SECONDS`) preventing accidental button spam and shows a neutral confirmation banner (`"If an unverified account exists for that address, a new verification link has been sent."`) to avoid confirming arbitrary account existence (`SEC7`).
- **Navigation Links**:
  - `"Back to login"` -> `<Link href="/login">`
  - `"Use a different email"` -> `<Link href="/register">`

## Data / DB Tables & Volumes Touched
- None directly; interacts solely with Supabase GoTrue Auth (`auth.users.email_confirmed_at` / `confirmation_sent_at`) and reads `GET /api/v1/me/profile` (`public.profiles`) once email confirmation succeeds.

## Error Handling
- Empty or malformed email on resend triggers inline client validation without invoking Supabase Auth.
- Supabase GoTrue `429` (`over_email_send_rate_limit`) displays `"Please wait a minute before requesting another verification email."` and activates/preserves the cooldown timer.
- Transient network errors or non-rate-limit Supabase errors render a safe inline alert without clearing the entered email.
- If the `"I've verified my email"` check still sees `email_confirmed_at == null`, displays `"Your email is not verified yet. Please click the 24-hour link in your inbox or resend a new link."`
- If `api.profile.getMe()` throws `403 profile_incomplete` after confirmation, routes directly to `/onboarding`.

## Config / Env
- Uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (via `frontend/src/lib/supabase/client.ts`).
- Uses `NEXT_PUBLIC_API_URL` (via `frontend/src/lib/api/client.ts`).
- Supabase Auth server settings (`supabase/config.jsonc` / hosted Auth dashboard) must configure the 24-hour verification token expiry (`AUTH3`) and allow `${NEXT_PUBLIC_APP_URL}/auth/callback` in Redirect URLs (`docs/database/hosted-deployment.md`).

## Test Notes
- Component tests (`src/app/(auth)/verify/page.test.tsx` via Vitest + `@testing-library/react` with mocked `supabase`, `api.profile.getMe`, `sessionStorage`, and `next/navigation`):
  - Renders the 24-hour verification expiry notice (`AUTH3`), `"Resend verification email"` button, and `/login` link.
  - Reads pending email from `sessionStorage` and calls `supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo } })` on click, then enforces the 60s cooldown state.
  - Handles Supabase `429` rate-limit response cleanly without crashing.
  - When `supabase.auth.getUser()` returns a user with `email_confirmed_at` set and `api.profile.getMe()` returns `is_profile_complete: false`, redirects to `/onboarding`; when `is_profile_complete: true`, redirects to `/dashboard`.
  - When `getUser()` still reports `email_confirmed_at == null` on manual check, displays the not-yet-verified guidance message.
