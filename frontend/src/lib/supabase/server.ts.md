# `frontend/src/lib/supabase/server.ts`

**Purpose**: Server-side Supabase client for Server Components and Route Handlers. Reads/writes cookies to maintain the session.

## Export

```ts
export async function createServerSupabase() {
    const cookieStore = await cookies()
    return createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        { cookies: { get, set, remove } }
    )
}
```

## Notes
- Called in Server Components to get the current session's JWT for forwarding to Go APIs.
- Route Handlers use this to validate auth before proxying requests to Kong.
