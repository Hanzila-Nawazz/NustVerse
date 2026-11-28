# `frontend/src/app/layout.tsx`

## Purpose
Next.js App Router root layout wrapping every public, authentication, onboarding, student, moderator, and administrator route in NustVerse (`MNT1`, `PER2`, `SEC7`, `SEC8`). Configures the `<html lang="en">` root, loads `Inter` and `JetBrains_Mono` via `next/font/google`, imports global Tailwind CSS tokens matching the NustVerse design system (`frontend/tailwind.config.ts`), defines canonical SEO/viewport `metadata`, and wraps page trees in a client-boundary `<Providers>` shell (`QueryClientProvider` without leaking per-request React Query caches or server-only secrets).

**Architectural & Contradiction Reconciliation**:
- **Removes deprecated `AuthProvider` / `useAuth` stub**: Canonical frontend blueprints (`frontend/src/middleware.ts`, `frontend/src/components/layout/AppShell.tsx`, `frontend/src/app/(auth)/login/page.tsx`, `frontend/src/app/(auth)/verify/page.tsx`) do **not** wrap the entire application in a global `useAuth` context provider. Session state is enforced at the edge by `frontend/src/middleware.ts` via `@supabase/ssr` cookies, client tokens come from `frontend/src/lib/supabase/client.ts` (`getAccessToken`, `subscribeAuthState`), and authenticated pages fetch `api.profile.getMe()` inside `<AppShell>`. Removing `AuthProvider` from `RootLayout` ensures public routes (`/`, `/login`, `/register`, `/verify`) never trigger unauthenticated profile requests or block static/SSR rendering.
- **Preserves Server Component boundary for `metadata` & `viewport`**: In Next.js 15 App Router, `export const metadata` cannot coexist with `"use client"`. `RootLayout` stays a pure Server Component and delegates `QueryClientProvider` instantiation (`useState(() => new QueryClient(...))`) to a lightweight client boundary (`Providers` / `QueryProvider`) so React Query hooks (`useSearch`, `useResource`) work cleanly alongside `AppShell` without sharing one global `QueryClient` across SSR requests.
- **Aligns fonts & palette with `frontend/tailwind.config.ts`**: Exposes CSS variables `--font-inter` (bound to `heading`/`body`) and `--font-jetbrains-mono` (bound to `mono`) and applies the light surface palette (`bg-[#F8F9FA] text-[#212529]`).

## Imports
- `import type { Metadata, Viewport } from "next"`
- `import { Inter, JetBrains_Mono } from "next/font/google"`
- `import type { ReactNode } from "react"`
- `import "./globals.css"`
- `import { QueryProvider } from "@/components/providers/QueryProvider"` *(or local `"use client"` `<Providers>` boundary providing `@tanstack/react-query`'s `QueryClientProvider`)*

## Exports
```tsx
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: {
    default: "NustVerse — Academic Resource Platform",
    template: "%s | NustVerse",
  },
  description:
    "Verified NUST student platform for sharing and discovering course-organized academic resources across campuses, schools, terms, and instructors.",
  applicationName: "NustVerse",
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1E3A5F",
};

export interface RootLayoutProps {
  children: ReactNode;
}

export default function RootLayout({ children }: RootLayoutProps): React.JSX.Element;
```

Internal font loader bindings (module-scoped, evaluated at build time by `next/font`):
```ts
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-jetbrains-mono",
});
```

## Connections to Other Files
- Applies Tailwind theme tokens and font CSS variables defined in `frontend/tailwind.config.ts` (`--font-inter` -> `font-heading` / `font-body`, `--font-jetbrains-mono` -> `font-mono`, brand colors `#1E3A5F`, `#2D7DD2`, `#F4A261`, `#F8F9FA`, `#212529`).
- Wraps all Next.js App Router pages and nested layouts:
  - Public & Auth: `frontend/src/app/page.tsx` (`/`), `frontend/src/app/(auth)/login/page.tsx` (`/login`), `frontend/src/app/(auth)/register/page.tsx` (`/register`), `frontend/src/app/(auth)/verify/page.tsx` (`/verify`)
  - Onboarding & Student App (which compose `frontend/src/components/layout/AppShell.tsx`): `frontend/src/app/onboarding/page.tsx`, `frontend/src/app/dashboard/page.tsx`, `frontend/src/app/(app)/courses/page.tsx`, `frontend/src/app/search/page.tsx`, `frontend/src/app/resources/[id]/page.tsx`, `frontend/src/app/contribute/page.tsx`, `frontend/src/app/profile/page.tsx`, `frontend/src/app/users/[id]/page.tsx`, `frontend/src/app/notifications/page.tsx`, `frontend/src/app/moderator/page.tsx`, `frontend/src/app/admin/page.tsx`.
- Built and bundled into `.next/standalone` by `infra/docker/frontend.Dockerfile` (and `frontend/Dockerfile`) with `frontend/next.config.ts` (`output: "standalone"`).
- Edge session refresh and route gating run ahead of layout rendering in `frontend/src/middleware.ts`.

## Endpoints / Logic Owned
- **Document Skeleton & Accessibility**:
  - Renders `<html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>` and `<body className="min-h-screen bg-brand-surface text-brand-text font-body antialiased selection:bg-brand-secondary/20">`.
  - Includes a keyboard-accessible skip link (`<a href="#main-content" className="sr-only focus:not-sr-only ...">Skip to main content</a>`) above `{children}` inside `<QueryProvider>`.
- **Font Optimization (`PER2`)**:
  - Uses `next/font/google` with `display: "swap"` so Google Fonts are self-hosted at Next.js build time (zero external runtime requests to `fonts.googleapis.com` in offline/restricted environments and zero layout shift).
- **Client Provider Boundary (`QueryProvider`)**:
  - Configures default `@tanstack/react-query` options: `staleTime: 30_000` (30s), `gcTime: 5 * 60_000`, `refetchOnWindowFocus: false`, and `retry` skipping `ApiError` statuses `401`, `403`, `404`, and `422`.
  - Creates the `QueryClient` inside `useState` so Server Components never share cached user data across requests (`SEC7`, `SEC8`).
- **Zero Auth Blocking at Root**:
  - Does not fetch Supabase sessions or `/api/v1/me/profile` in `RootLayout` so `/` and `/login` remain fast (`PER2`) and unauthenticated visitors do not trigger errors.

## DB Tables & Columns Touched
- None; `RootLayout` performs zero database, Supabase, or Kong API calls.

## Error Handling
- Because `RootLayout` avoids network/session fetches, transient backend or Supabase outages never crash the root document shell; route-level error boundaries (`error.tsx`) and `AppShell` handle API failures (`401`, `403`, `503`) gracefully.
- `QueryProvider` avoids retrying non-transient `4xx` `ApiError` responses (`401`, `403`, `404`, `422`) to prevent redundant Kong rate-limit consumption (`SEC4`).
- Never embeds or serializes server-only environment variables (`SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `INTERNAL_API_URL`) into the client layout payload (`SEC8`).

## Config / Env Vars
- None read directly by `RootLayout` (`next/font` runs at build time).
- Child client providers/components rely solely on public browser env vars (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_ENV`) injected at build time per `infra/docker/frontend.Dockerfile`.

## Test Notes
- Component & build verification (`src/app/layout.test.tsx` via Vitest + `@testing-library/react` and `npm run build`):
  - Renders `<html lang="en">` with font CSS variable classes and mounts children inside `QueryClientProvider` without invoking `fetch` or Supabase auth on mount.
  - Exports valid Next.js `metadata` (`title.default`, `description`, `robots`) and `viewport` (`themeColor: "#1E3A5F"`) from a Server Component module (no `"use client"` directive).
  - `cd frontend && npm run typecheck && npm run build` builds `.next/standalone` cleanly without cross-request `QueryClient` warnings or Google Fonts network failures.
