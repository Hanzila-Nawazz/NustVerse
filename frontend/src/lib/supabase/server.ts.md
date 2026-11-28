# `frontend/src/lib/supabase/server.ts`

## Exports
```ts
export async function createClient(): Promise<SupabaseClient>;
```

Import server-only, createServerClient from @supabase/ssr, cookies from next/headers,
and type SupabaseClient from @supabase/supabase-js. Next.js 15 cookies() is async:
await cookies() before creating the client. Do not use a file-level use server directive.
Use NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, failing clearly if
missing. Cookie adapter getAll reads the request store; setAll applies each supplied
cookie's options. Server Components cannot mutate cookies; tolerate that known case
and rely on src/middleware.ts for refresh. Route Handlers persist refreshed cookies.
Browser auth uses the same SSR cookie session; cookies are not claimed to be HttpOnly
because the Supabase browser client must read them. No generated Database type exists,
and all app data goes through the Go API instead of direct public-table access.
Call auth.getUser() for verified identity; getSession() alone is not authorization.
Never use or expose a service-role key or log tokens/cookies.
Tests mock async cookies(), verify getAll/setAll, known Server Component write errors,
missing env handling and request isolation. All tests use synthetic credentials.
