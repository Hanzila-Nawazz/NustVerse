# `frontend/src/app/(auth)/register/page.tsx`

## Purpose
Student registration page served at `/register` (the `(auth)` route-group prefix is omitted from URLs in Next.js App Router). Implements `AUTH1`–`AUTH3`, `SEC4`, `SEC7`. Collects a NUST institutional email address and password, calls `supabase.auth.signUp`, stores the pending email in `sessionStorage` for the `/verify` page, and immediately navigates there. Email domain eligibility is enforced server-side by Supabase GoTrue's `allowed_email_domains` table (see `supabase/migrations/20261125000100_create_academic_catalogue.sql`); a lightweight client-side suffix check provides early feedback only.

**Route-group alignment**: `(auth)` is a Next.js route group, so this page serves `/register` — not `/auth/register`. Siblings `(auth)/login/page.tsx` and `(auth)/verify/page.tsx` follow the same rule.

**Architectural decisions**:
- Does NOT call `useAuth().signUp` from `frontend/src/hooks/useAuth.ts` (that stub uses `emailRedirectTo: /auth/verify` which is a stale path). Calls `supabase.auth.signUp` directly with `emailRedirectTo` pointing to `/auth/callback?next=/onboarding`.
- After signup, stores the entered email under `VERIFICATION_EMAIL_STORAGE_KEY = "nustverse_pending_verify_email"` in `sessionStorage` so `(auth)/verify/page.tsx` can pre-fill the resend form even though GoTrue returns `session: null` for unconfirmed signups.
- Does not store the password anywhere beyond the controlled input lifetime.

## Imports
```ts
"use client"
import { useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, UserPlus } from "lucide-react"
import { supabase } from "@/lib/supabase/client"
```

## Exports
```tsx
export default function RegisterPage(): React.JSX.Element;
```

Internal constants and helpers (module-scoped, not exported):
```ts
const VERIFICATION_EMAIL_STORAGE_KEY = "nustverse_pending_verify_email";

/** Returns true when value looks like `local@domain.ext` (basic RFC shape, not exhaustive). */
function isBasicEmail(value: string): boolean;

/**
 * Returns true when the email suffix matches a known NUST institutional pattern.
 * This is a client-side hint only; authoritative check is in allowed_email_domains.
 * Pattern: ends with `.edu.pk` or `.nust.edu.pk` or any subdomain of `nust.edu.pk`.
 */
function looksLikeNustEmail(email: string): boolean;

/**
 * AUTH2 — password strength: >= 8 chars, at least one letter AND one digit.
 */
function isStrongPassword(password: string): boolean;

function buildEmailRedirectUrl(origin: string): string;
// Returns: `${origin}/auth/callback?next=/onboarding`
```

## Connections to Other Files
- Uses `supabase` (browser client) from `frontend/src/lib/supabase/client.ts` — calls `supabase.auth.signUp`.
- Navigates to `/verify` (`frontend/src/app/(auth)/verify/page.tsx`) on success, sharing `VERIFICATION_EMAIL_STORAGE_KEY` written here and read there.
- Links to `/login` (`frontend/src/app/(auth)/login/page.tsx`).
- Route group resolved at `/register`; protected routes under `(app)/` are guarded by `frontend/src/middleware.ts` (redirects authenticated complete profiles away from `/register` to `/dashboard`).
- Domain check is enforced by `allowed_email_domains` table (migration `20261125000100`), read server-side via Supabase GoTrue; front-end only uses the `api.auth.getAllowedDomains()` call from `frontend/src/lib/api/client.ts` optionally to populate a domain hint list.

## Endpoints / Logic Owned

### Form Fields
| Field | Type | Validation |
|---|---|---|
| `email` | `type="email"` | `isBasicEmail` + `looksLikeNustEmail` hint; lowercased + trimmed on submit |
| `password` | `type="password"` | `isStrongPassword`: length ≥ 8, ≥1 letter, ≥1 digit (`AUTH2`) |
| `confirmPassword` | `type="password"` | must match `password` |

Show/hide toggle for both password fields (via `Eye` / `EyeOff` icons); password values are never stored in `localStorage` or logs.

### Submission Logic (`AUTH1`–`AUTH3`)
1. Client-side validation (email shape, password strength, confirm match) — inline field errors; no network call if any fail.
2. `const { data, error } = await supabase.auth.signUp({ email: trimmedEmail, password, options: { emailRedirectTo: buildEmailRedirectUrl(window.location.origin) } })`
3. **On error from GoTrue**:
   - Domain not allowed (`"User already registered"` or GoTrue custom error when domain not in `allowed_email_domains`) → `"Only institutional NUST email addresses are accepted. Check your email domain."` (`AUTH1`)
   - `"User already registered"` with confirmed account → neutral message `"An account with this email already exists."` without revealing verification state (`SEC7`)
   - Rate limit (`429`) → `"Too many registration attempts. Please wait before trying again."` (`SEC4`)
   - Other → generic `"Registration failed. Please try again."` with the Supabase message in dev mode only.
4. **On success** (`data.user` returned, `email_confirmed_at` absent since not yet verified):
   - `sessionStorage.setItem(VERIFICATION_EMAIL_STORAGE_KEY, trimmedEmail)`
   - `router.replace("/verify")`

### Navigation Links
- `"Already have an account? Sign in"` → `<Link href="/login">`

## DB Tables / Columns Touched
None directly from the browser. Supabase GoTrue writes to `auth.users` (`id`, `email`, `encrypted_password`, `confirmation_token`, `confirmation_sent_at`). The `allowed_email_domains` table (`public.allowed_email_domains`: `domain`, `is_active`) is consulted by GoTrue server-side during signup to enforce `AUTH1`.

## Error Handling
- Empty/invalid email → inline field error; no network call.
- Weak password (< 8 chars, missing letter or digit) → inline field error listing the specific unmet criterion.
- Mismatched confirm password → inline field error; no network call.
- GoTrue domain rejection → `"Only institutional NUST email addresses are accepted."` (`AUTH1`).
- GoTrue `429` → cooldown message.
- Generic GoTrue error → safe inline alert without leaking internal messages to production users.

## Config / Env Vars
- `NEXT_PUBLIC_SUPABASE_URL` — via `frontend/src/lib/supabase/client.ts`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — via `frontend/src/lib/supabase/client.ts`

## Test Notes
Component tests (`src/app/(auth)/register/page.test.tsx` via Vitest + `@testing-library/react` with mocked `supabase` and `next/navigation`):
- Renders email, password, confirmPassword fields and a link to `/login`.
- Rejects empty email or password without invoking `supabase.auth.signUp`.
- Rejects password shorter than 8 chars or with no digit, with inline field error.
- Rejects mismatched confirm password inline.
- Calls `supabase.auth.signUp` with lowercased trimmed email and correct `emailRedirectTo`.
- On success: writes `sessionStorage` key and redirects to `/verify`.
- On GoTrue domain error: displays domain-rejection message, does not redirect.
- On GoTrue `429`: displays rate-limit message.
- Never logs or stores raw password value.
