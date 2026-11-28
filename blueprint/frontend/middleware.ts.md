# Blueprint: `frontend/middleware.ts`

## Purpose

Next.js **Edge Middleware** that runs on every incoming request **before** any page or
route handler is rendered. It has two responsibilities:

1. **Session refresh** — creates a Supabase SSR server client, calls
   `supabase.auth.getUser()` to validate the cookie-stored JWT and silently refresh it
   when the access token has expired. This keeps the `sb-<project>-auth-token` cookie
   up to date without a full page reload.

2. **Route protection (auth guard)** — redirects unauthenticated users away from
   protected routes and redirects authenticated users away from auth routes, enforcing
   the requirement that "guests cannot browse resources; verified students must complete
   their academic profiles before using the rest of the site" (PROJECT_CONTEXT.md).

The middleware runs at the **Edge Runtime** so it must import nothing that depends on
Node.js-only APIs.

---

## File location

```
frontend/middleware.ts          ← Next.js convention: adjacent to src/, not inside it
```

---

## Imports

```ts
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import type { Database } from '@/lib/types/api';  // frontend/src/lib/types/api.ts
```

> [!NOTE]
> The middleware creates its **own** Supabase client inline (not via
> `frontend/src/lib/supabase/server.ts`) because the Edge Runtime requires the cookie
> read/write to go through `request.cookies` and `response.cookies`, not `next/headers`.

---

## Exports

```ts
// Default export — Next.js convention for middleware.
export default async function middleware(request: NextRequest): Promise<NextResponse>;

// config — tells Next.js which paths to run the middleware on.
export const config: { matcher: string[] };
```

---

## `config.matcher`

```ts
export const config = {
  matcher: [
    /*
     * Match every path EXCEPT:
     *   - _next/static  (static assets)
     *   - _next/image   (image optimisation)
     *   - favicon.ico
     *   - public files with an extension (e.g. .png, .svg)
     * This is the standard @supabase/ssr recommended pattern.
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
```

---

## Route protection rules

| Request path prefix | Unauthenticated | Authenticated (profile incomplete) | Authenticated (profile complete) |
|---|---|---|---|
| `/` (landing) | Allow | Allow | Allow |
| `/(auth)/*` — `/login`, `/register`, `/verify` | Allow | Redirect → `/dashboard` | Redirect → `/dashboard` |
| `/(app)/*` — `/dashboard`, `/search`, `/upload`, etc. | Redirect → `/login` | Redirect → `/onboarding` | Allow |
| `/onboarding` | Redirect → `/login` | Allow | Redirect → `/dashboard` |
| `/api/*` route handlers | Pass through (handlers validate JWT themselves) | Pass through | Pass through |

**Profile completeness** is determined by checking `user_metadata.profile_complete`
(a boolean written by the identity-catalogue service to `auth.users.user_metadata` on
profile save). Middleware does NOT query the `profiles` table directly (Edge Runtime has
no DB access).

---

## Implementation

```ts
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

export default async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Persist refreshed tokens to both the request and the response.
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // IMPORTANT: do NOT use getSession() here — it trusts the JWT without
  // server-side verification. getUser() makes a network call to Supabase Auth
  // and returns null for expired/invalid tokens.
  const { data: { user } } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  const isAuthRoute = pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/verify');
  const isAppRoute = pathname.startsWith('/dashboard') ||
    pathname.startsWith('/search') ||
    pathname.startsWith('/upload') ||
    pathname.startsWith('/resources') ||
    pathname.startsWith('/courses') ||
    pathname.startsWith('/profile') ||
    pathname.startsWith('/moderator') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/notifications');
  const isOnboarding = pathname === '/onboarding';

  if (!user) {
    // Unauthenticated: block app routes and onboarding.
    if (isAppRoute || isOnboarding) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      return NextResponse.redirect(url);
    }
    return supabaseResponse;
  }

  // Authenticated user.
  const profileComplete = user.user_metadata?.profile_complete === true;

  if (isAuthRoute) {
    // Already logged in — send away from auth pages.
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    return NextResponse.redirect(url);
  }

  if (isAppRoute && !isOnboarding && !profileComplete) {
    // Profile incomplete — force onboarding.
    const url = request.nextUrl.clone();
    url.pathname = '/onboarding';
    return NextResponse.redirect(url);
  }

  if (isOnboarding && profileComplete) {
    // Profile already complete — skip onboarding.
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
```

---

## Connections to other files

| File | Relationship |
|---|---|
| `frontend/src/lib/supabase/server.ts` | Sibling server client; middleware uses its own inline client for Edge compatibility |
| `frontend/src/lib/supabase/client.ts` | Browser-side client; middleware does not import it |
| `frontend/src/lib/types/api.ts` | Provides the `Database` generic for the Supabase client |
| `frontend/src/app/(auth)/login/page.tsx` | Destination for unauthenticated redirects |
| `frontend/src/app/(app)/dashboard/page.tsx` | Destination for authenticated users redirected away from auth routes |
| `frontend/src/app/onboarding/page.tsx` | Destination for incomplete-profile redirects |
| `frontend/src/app/(app)/layout.tsx` | Secondary auth check in RSC (belt-and-suspenders; middleware is first line of defence) |
| `frontend/next.config.ts` | No direct dependency, but `NEXT_PUBLIC_SUPABASE_*` env vars must be set at build time |
| `frontend/src/hooks/useAuth.ts` | Client-side session hook; middleware ensures the cookie is fresh before the hook reads it |

---

## Endpoints / logic owned

The middleware is not an HTTP endpoint. It intercepts every matched request (see `config.matcher`) and either mutates the response cookies (token refresh) or issues a redirect. No JSON is returned.

---

## DB tables / columns touched

None directly. The only database interaction is `supabase.auth.getUser()` which calls the
Supabase Auth REST API (`/auth/v1/user`) — it does not query any `public.*` application
table. `user_metadata.profile_complete` is stored in `auth.users` (Supabase-managed).

---

## Error handling

| Scenario | Behaviour |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` missing | `createServerClient` throws; Next.js build fails at `!` assertion |
| `getUser()` network error (Supabase Auth unreachable) | `user` is `null`; protected routes redirect to `/login` (fail-safe) |
| Cookie refresh fails | `setAll` silently completes; on the next request the client will retry the refresh |
| Supabase Auth returns an invalid/expired token | `user` is `null`; protected routes redirect to `/login` |

> [!WARNING]
> Do not replace `getUser()` with `getSession()`. `getSession()` trusts the cookie's JWT
> without network verification and cannot detect server-side revocation.

---

## Config / env vars

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase project REST URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Supabase anon/public key (Edge-safe) |

---

## Test notes

- **Unit — unauthenticated access to `/dashboard`**: mock `getUser()` returning
  `{ data: { user: null } }`; assert redirect to `/login`.
- **Unit — authenticated with complete profile accessing `/login`**: mock returning a
  user with `user_metadata.profile_complete = true`; assert redirect to `/dashboard`.
- **Unit — authenticated with incomplete profile accessing `/dashboard`**: mock
  `profile_complete = false`; assert redirect to `/onboarding`.
- **Unit — authenticated complete profile accessing `/dashboard`**: assert `NextResponse.next()`.
- **Unit — static asset path `/_next/static/foo.js`**: assert middleware is NOT called
  (matcher excludes it).
- **Integration**: spin up Next.js dev server; sign in; expire the token manually;
  make a request; assert the `sb-<project>-auth-token` cookie is refreshed in the
  response `Set-Cookie` header.
- **Security**: assert that unauthenticated requests to `/admin` and `/moderator` are
  redirected even if a forged cookie is present (relies on `getUser()` server-side
  verification, not local JWT decode).
