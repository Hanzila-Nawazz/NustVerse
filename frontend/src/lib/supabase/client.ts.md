# `frontend/src/lib/supabase/client.ts`

## Purpose
Browser-side Supabase client for the NustVerse frontend (`AUTH1`–`AUTH4`, `SEC3`, `SEC6`, `SEC8`). Creates and exports a singleton `@supabase/ssr` browser client used by Client Components and hooks for authentication actions (`signUp`, `signInWithPassword`, `signOut`, `resend`, `resetPasswordForEmail`, `onAuthStateChange`, `getUser`), and exports utility helpers (`getAccessToken`, `signOutSession`, `subscribeAuthState`) consumed by `AppShell.tsx` and `frontend/src/lib/api/client.ts`.

**Key invariants**:
- Only the `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public, safe for browser) is used here. The service-role key (`SUPABASE_SERVICE_ROLE_KEY`) must never appear in any file under `frontend/src/`.
- The singleton pattern (`supabase`) avoids multiple GoTrue subscription listeners being registered across re-renders.
- `getAccessToken()` is called by `api/client.ts` for every authenticated request and must handle the case where the session has expired (returns `null`; `apiRequest` omits `Authorization` and the Go backend returns `401`).

## Imports
```ts
import { createBrowserClient } from "@supabase/ssr"
import type { Session, User, AuthChangeEvent } from "@supabase/supabase-js"
```

## Exports
```ts
/**
 * Singleton browser-side Supabase client. Initialized once at module load time.
 * Uses @supabase/ssr createBrowserClient so session tokens are stored in cookies
 * (not localStorage) and are accessible to Next.js Server Components / middleware.
 */
export const supabase: ReturnType<typeof createBrowserClient>;

// Initialized as:
// export const supabase = createBrowserClient(
//   process.env.NEXT_PUBLIC_SUPABASE_URL!,
//   process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
// )

/**
 * Returns the current session's JWT access token for attaching to Go API requests,
 * or null if the user is unauthenticated or the session has expired/failed to refresh.
 * Called by frontend/src/lib/api/client.ts apiRequest() when accessToken is not
 * explicitly provided.
 */
export async function getAccessToken(): Promise<string | null>;

/**
 * Signs out the current user: calls supabase.auth.signOut() which clears the
 * @supabase/ssr session cookies. Callers (AppShell.tsx, (auth)/login/page.tsx)
 * redirect to /login after awaiting this function.
 * Never throws — swallows GoTrue errors so callers can always clear local UI state.
 */
export async function signOutSession(): Promise<void>;

/**
 * Subscribes to Supabase Auth state changes (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED,
 * USER_UPDATED, PASSWORD_RECOVERY). Returns the unsubscribe function; callers must
 * invoke it in a useEffect cleanup to avoid memory leaks.
 *
 * Used by AppShell.tsx to detect SIGNED_OUT and redirect to /login, and to
 * re-fetch api.profile.getMe() after TOKEN_REFRESHED.
 */
export function subscribeAuthState(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): () => void;

/**
 * Constant shared with (auth)/register/page.tsx and (auth)/verify/page.tsx.
 * Key under which a pending verification email address is temporarily stored in
 * sessionStorage so the /verify page can pre-fill the resend form even when
 * GoTrue returns session: null for unconfirmed signups.
 */
export const VERIFICATION_EMAIL_STORAGE_KEY = "nustverse_pending_verify_email";
```

## Implementation Details

### `createBrowserClient` options
```ts
// No explicit cookie options needed; @supabase/ssr defaults to document.cookie
// which is compatible with Next.js App Router and middleware cookie refresh.
export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)
```

### `getAccessToken`
```ts
export async function getAccessToken(): Promise<string | null> {
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error || !session) return null
  return session.access_token ?? null
}
```

Callers in `api/client.ts`:
```ts
// if options.accessToken === undefined → call getAccessToken()
// if options.accessToken === null → omit Authorization (public endpoint)
// if options.accessToken is a string → use it directly (SSR injection)
```

### `signOutSession`
```ts
export async function signOutSession(): Promise<void> {
  try {
    await supabase.auth.signOut()
  } catch {
    // Swallow — cookies are cleared by @supabase/ssr on the next request anyway.
  }
}
```

### `subscribeAuthState`
```ts
export function subscribeAuthState(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): () => void {
  const { data: { subscription } } = supabase.auth.onAuthStateChange(callback)
  return () => subscription.unsubscribe()
}
```

## Connections to Other Files
- **`frontend/src/lib/supabase/server.ts`** — the server-side counterpart using `createServerClient`; shares the same `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` env vars but reads/writes cookies from Next.js headers.
- **`frontend/src/lib/api/client.ts`** — imports `getAccessToken` to inject `Authorization: Bearer <token>` on every authenticated `apiRequest`.
- **`frontend/src/components/layout/AppShell.tsx`** — imports `signOutSession` and `subscribeAuthState` to handle sign-out and auth-state-change navigation.
- **`frontend/src/app/(auth)/register/page.tsx`** — imports `supabase` for `signUp`, imports `VERIFICATION_EMAIL_STORAGE_KEY`.
- **`frontend/src/app/(auth)/login/page.tsx`** — imports `supabase` for `signInWithPassword`, `getUser`, `resetPasswordForEmail`.
- **`frontend/src/app/(auth)/verify/page.tsx`** — imports `supabase` for `resend`, `getUser`, `onAuthStateChange`, imports `VERIFICATION_EMAIL_STORAGE_KEY`.
- **`frontend/src/hooks/useAuth.ts`** — imports `supabase` as its underlying client.
- **`frontend/src/middleware.ts`** — uses its own `createServerClient` from `@supabase/ssr`; does NOT import this module (middleware runs at the edge before browser JS executes).

## DB Tables / Columns Touched
None. Supabase GoTrue manages `auth.users` (`id`, `email`, `encrypted_password`, `email_confirmed_at`, `confirmation_token`, `confirmation_sent_at`) server-side. The browser client communicates only with the GoTrue REST API (`/auth/v1/*`).

## Error Handling
- `createBrowserClient` requires both `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to be non-empty. If either is missing, Next.js build fails at the TypeScript `!` assertion level, surfacing a clear build error.
- `getAccessToken` returns `null` on session expiry or GoTrue transient error; `api/client.ts` then omits `Authorization` and Go services return `401 unauthorized`, which callers handle via `ApiError.isUnauthorized`.
- `signOutSession` never throws; GoTrue cookie expiry is idempotent.
- `subscribeAuthState` unsubscribe function must be called in `useEffect` cleanup to avoid memory leaks during hot-module-replacement or component unmount.

## Config / Env Vars
| Variable | Access | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Build + Runtime | GoTrue REST base URL (e.g. `https://<project>.supabase.co`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Build + Runtime | Public anon JWT for client-side Supabase calls |

Both are `NEXT_PUBLIC_*` and are safe to embed in browser bundles. Neither is the service-role key.

## Test Notes
Unit tests (`src/lib/supabase/client.test.ts` via Vitest with mocked `@supabase/ssr`):
- `getAccessToken()` returns `session.access_token` when GoTrue reports a live session, and returns `null` when `getSession()` resolves with `{ data: { session: null } }` (unauthenticated) or rejects with an error.
- `signOutSession()` calls `supabase.auth.signOut()` and resolves without throwing even when GoTrue throws.
- `subscribeAuthState(cb)` registers `onAuthStateChange` and the returned function calls `subscription.unsubscribe()`.
- `VERIFICATION_EMAIL_STORAGE_KEY` equals `"nustverse_pending_verify_email"` (must stay in sync with `(auth)/register/page.tsx` and `(auth)/verify/page.tsx`).
- Build verification: `NEXT_PUBLIC_SUPABASE_URL=""` or missing causes TypeScript `!` assertion to fail at compile time, caught by `npm run typecheck`.
