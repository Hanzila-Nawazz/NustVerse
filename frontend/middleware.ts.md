# `frontend/middleware.ts`

**Purpose**: Next.js Edge Middleware. Runs on every request before rendering. Handles session refresh and route protection.

## Logic

```ts
export async function middleware(request: NextRequest) {
    // 1. Refresh Supabase session cookie using @supabase/ssr
    const { supabase, response } = createServerClient(request)
    const { data: { session } } = await supabase.auth.getSession()

    // 2. Protected route guard
    const isProtectedRoute = !request.nextUrl.pathname.startsWith('/auth')
        && request.nextUrl.pathname !== '/'
    if (isProtectedRoute && !session) {
        return NextResponse.redirect(new URL('/auth/login', request.url))
    }

    // 3. Auth pages redirect authenticated users to dashboard
    const isAuthRoute = request.nextUrl.pathname.startsWith('/auth')
    if (isAuthRoute && session) {
        return NextResponse.redirect(new URL('/dashboard', request.url))
    }

    return response
}

export const config = {
    matcher: ['/((?!_next/static|_next/image|favicon.ico|health).*)'],
}
```

## Notes
- Session refresh keeps the JWT cookie alive without requiring a full reload.
- Profile completion check (must have programme/batch set before accessing most pages) is enforced at the layout level in `src/app/(app)/layout.tsx`, not in middleware, to avoid Edge runtime DB calls.
