# Blueprint: `frontend/src/components/layout/Navbar.tsx`

## Purpose
Top navigation bar rendered inside the authenticated app shell. Shows the NustVerse logo/wordmark, the global search input (delegating to `SearchBar`), user identity (avatar + display name from the Supabase session), unread notification badge, and a "Contribute" CTA. On narrow viewports the search and secondary links collapse to a hamburger/icon bar. This component does **not** own routing or auth state; it consumes them from context.

---

## Imports

```ts
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell, Upload, LogOut, User } from 'lucide-react';           // icon library in package.json
import { createClient } from '@/lib/supabase/client';                // frontend/src/lib/supabase/client.ts
import SearchBar from '@/components/search/SearchBar';               // frontend/src/components/search/SearchBar.tsx
import { useAuth } from '@/hooks/useAuth';                           // frontend/src/hooks/useAuth.ts (future)
```

---

## Exports

```ts
// Default export — no named exports from this file.
export default function Navbar(): JSX.Element;
```

---

## Props / Internal state

| Item | Type | Description |
|---|---|---|
| `session` | `Session \| null` | Obtained via `useAuth()` hook (wraps Supabase `onAuthStateChange`). |
| `unreadCount` | `number` | Count of `notifications` rows where `read_at IS NULL` for the current user. Fetched on mount via the API client; re-fetched on window focus. |
| `searchQuery` | `string` | Controlled value passed to `<SearchBar>` for URL-driven pre-population. |

---

## Component behaviour

1. **Mount**: reads `useAuth()` to get `session.user`. If `null` and the route is under `/(app)/*`, the Next.js middleware already redirects; Navbar renders nothing (returns `null`) as a safety guard.
2. **Unread notifications**: `GET /notifications?unread=true` via the shared API client returns `{ count: number }`. Polled every 60 seconds and on tab focus using `useEffect` + `visibilitychange`. Shows a red pill badge on the `<Bell>` icon.
3. **Search integration**: wraps `<SearchBar>` which manages its own debounced autocomplete. Navbar passes `initialQuery` from `useSearchParams()` so the bar pre-fills on the `/search` page.
4. **Sign-out**: calls `createClient().auth.signOut()`, then `router.push('/login')`. Displays a spinner on the avatar button while the call is in-flight.
5. **Responsive**: Tailwind `md:flex hidden` / `md:hidden flex` patterns. Mobile has a compact icon row; tablet+ shows the full bar.

---

## Connections to other files

| File | Relationship |
|---|---|
| `frontend/src/components/layout/AppShell.tsx` | Renders `<Navbar>` as the top slot |
| `frontend/src/components/search/SearchBar.tsx` | Embedded autocomplete input |
| `frontend/src/lib/supabase/client.ts` | Browser Supabase client for `signOut()` |
| `frontend/src/lib/supabase/server.ts` | **Not** imported here; server client only used in RSCs and route handlers |
| `frontend/src/hooks/useAuth.ts` | Provides current `Session` reactively |
| `frontend/src/lib/api/client.ts` | Wraps `fetch` with auth header; used for `/notifications` count |
| `frontend/src/app/(app)/layout.tsx` | Parent layout that wraps `<AppShell>` which renders this Navbar |
| `frontend/middleware.ts` | Governs whether the user even reaches an `/(app)` route |

---

## Endpoints / API calls owned

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/notifications?unread=true` | Fetches unread notification count. Response: `{ count: number }`. Handled by identity-catalogue service (or Next.js route handler proxying to it). |
| — | `supabase.auth.signOut()` | Client-side Supabase Auth call. No backend route. |

---

## DB tables touched
None directly. Unread count is derived from `notifications.read_at` queried through the backend API (identity-catalogue service), not directly from the browser.

---

## Error handling

| Scenario | Behaviour |
|---|---|
| `signOut()` fails | Toast error: "Sign-out failed. Try again." Button re-enabled. |
| Unread-count fetch fails | Badge hidden; silent retry next tick. Non-blocking. |
| `session` is `null` | Component renders `null`; middleware redirect handles navigation. |

---

## Config / env vars

| Variable | Usage |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Used by `createClient()` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Used by `createClient()` |
| `NEXT_PUBLIC_API_BASE_URL` | Base URL for backend API calls (e.g., `http://localhost:3001`) |

---

## Test notes

- Unit: render Navbar with a mock session → verify logo link `/dashboard`, Bell icon, avatar initial, Contribute button renders.
- Unit: `unreadCount > 0` → badge renders with correct number.
- Unit: signOut click → `supabase.auth.signOut` mock called; `router.push('/login')` called.
- Unit: `session = null` → returns `null` (renders nothing).
- Integration: on `/search?q=DS` Navbar's SearchBar receives `initialQuery="DS"`.
- Accessibility: navigation landmarks `<nav aria-label="Main">`, Bell `aria-label="Notifications (N unread)"`.
