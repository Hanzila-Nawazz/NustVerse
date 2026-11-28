# `frontend/src/app/auth/callback/route.ts`

## Exports
```ts
export async function GET(request: NextRequest): Promise<NextResponse>;
```

Import NextRequest/NextResponse from next/server and createClient from
@/lib/supabase/server. This route is public in src/middleware.ts.
Read code and next from the URL; require a nonempty code and exchange it using
await createClient(), then auth.exchangeCodeForSession(code). Persist returned
session cookies on the redirect response through the server client adapter.
Allow next only as a same-origin path starting with a single slash, with no
backslash/control characters; otherwise use /onboarding. Resolve relative to the
request origin and verify the resulting origin again. Never forward an external URL.
On missing/invalid/expired code, redirect to /verify?error=invalid_callback without
including the code or auth-provider diagnostics. On success redirect 303 to the
safe next path. Middleware and API profile gates still enforce account state.
Use only public Supabase URL/key env variables; no service-role key or app-table reads.
Tests mock Auth and cookies: valid exchange, rejected code, cookie persistence,
external/protocol-relative/encoded redirect attempts, and secret-free errors.
