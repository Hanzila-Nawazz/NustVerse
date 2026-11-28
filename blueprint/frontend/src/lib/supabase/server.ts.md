# Blueprint: `frontend/src/lib/supabase/server.ts`

## Purpose
Creates a **server-side Supabase client** (using `@supabase/ssr`) suitable for use in Next.js **Server Components, Route Handlers, and Server Actions**. Unlike the browser client (`client.ts`), this client reads and writes the auth session through the HTTP cookie headers using the Next.js `cookies()` API, so tokens are stored in `HttpOnly` cookies and are never exposed to JavaScript on the page. This is the canonical way to access Supabase on the server in Next.js App Router.

> [!IMPORTANT]
> This file must only be imported in server-side code (`use server` or server components). Importing it in a Client Component will cause a build error because `next/headers` is not available on the client.

---

## Dependencies (from `frontend/package.json`)

| Package | Version |
|---|---|
| `@supabase/supabase-js` | `^2.x` |
| `@supabase/ssr` | `^0.x` (required for Next.js App Router cookie handling) |
| `next` | `^15.x` |

---

## Imports

```ts
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/types/api';    // frontend/src/lib/types/api.ts — generated Supabase types
```

---

## Exports

```ts
/**
 * Creates a Supabase client for server-side use (Server Components, Route Handlers, Server Actions).
 * Must be called inside a Next.js request context where `cookies()` is available.
 *
 * @returns A typed Supabase client bound to the current request's cookie store.
 */
export function createClient(): ReturnType<typeof createServerClient<Database>>;
```

---

## Implementation

```ts
'use server';  // Not strictly needed but documents intent; actual server-only enforcement comes from next/headers.

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/types/api';

export function createClient() {
  const cookieStore = cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // setAll is called from Server Components where cookies cannot be
            // set. The middleware (frontend/middleware.ts) refreshes the session
            // cookie, so this error is safe to ignore in Server Components.
          }
        },
      },
    }
  );
}
```

---

## Cookie behaviour

| Cookie | Purpose |
|---|---|
| `sb-<project>-auth-token` | Stores the Supabase access + refresh token pair |

The `HttpOnly` and `SameSite=Lax` attributes are set by `@supabase/ssr` automatically. The `Secure` attribute is set in production when `NEXT_PUBLIC_SUPABASE_URL` uses HTTPS.

Session refresh is handled by `frontend/middleware.ts`, which calls `createClient()` on every request and re-sets the cookie if the access token was refreshed.

---

## Connections to other files

| File | Relationship |
|---|---|
| `frontend/src/lib/supabase/client.ts` | Browser-side counterpart using `localStorage` / in-memory storage |
| `frontend/middleware.ts` | Calls `createClient()` on every request to refresh the session |
| `frontend/src/app/(auth)/login/page.tsx` | Server Action uses this client to exchange OTP / magic link |
| `frontend/src/app/(auth)/verify/page.tsx` | Server Action reads and verifies email confirmation token |
| `frontend/src/app/(app)/layout.tsx` | RSC calls `createClient()` to get session for auth guard |
| `frontend/src/app/(app)/profile/page.tsx` | RSC reads profile data server-side |
| `frontend/src/lib/types/api.ts` | Provides the `Database` generic type for full type safety |
| `frontend/next.config.ts` | Supabase URL and key are validated at build time |

---

## Endpoints / Supabase calls

This module itself makes no direct HTTP calls; it creates a client instance that callers use. Common patterns:

```ts
// In a Server Component:
const supabase = createClient();
const { data: { session } } = await supabase.auth.getSession();
// session.user.id is the UUID matching profiles.id in the DB

// In a Route Handler:
const supabase = createClient();
const { data, error } = await supabase.auth.getUser();
```

---

## DB tables touched
None directly. Auth state is managed by Supabase Auth (`auth.users`); application tables (`profiles`, etc.) are queried through the Go backend API, not the browser Supabase client.

---

## Error handling

| Scenario | Behaviour |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` missing | `createServerClient` throws at construction time; server crashes at startup. Next.js build fails if `!` assertion is violated. |
| Session expired / no cookie | `getSession()` returns `{ session: null }`; callers redirect to `/login`. |
| Cookie set in Server Component | Silently swallowed in `setAll` catch block; middleware handles refresh instead. |

---

## Config / env vars

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase project URL (safe to expose — public) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Supabase anon key (safe to expose — public; enforces RLS) |

> [!NOTE]
> The server client uses the **anon key**, not the service-role key, because authentication is performed at the Supabase Auth layer and RLS policies govern data access in the browser-facing layer. Backend services use service-role credentials via their own PostgreSQL pool.

---

## Test notes

- Unit: mock `cookies()` from `next/headers`; call `createClient()` → assert the returned object has `.auth.getSession`.
- Unit: `setAll` called from a Server Component context (cookies read-only) → assert the catch block swallows the error and does not throw.
- Integration: Next.js middleware refreshes an expired token → assert `sb-<project>-auth-token` cookie is updated in the response.
- Security: confirm `HttpOnly` and `SameSite=Lax` attributes are set on the auth cookie in production responses.
- Confirm the module is not importable in a Client Component (Next.js build should emit a "server-only" error if attempted).
