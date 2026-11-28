# `frontend/src/app/page.tsx`

## Purpose
Public landing page served at `/` (`AUTH4`, `PER2`, `SEC7`, `PROJECT_CONTEXT.md`). Introduces NustVerse's verified NUST academic resource sharing model, guides new visitors into registration (`/register`) or sign-in (`/login`), explains the moderation/antivirus quality pipeline (`CHK1–7`, `MOD1–7`) and course-offering organization (`CAT1–6`, `SRCH1–9`), and renders statically with zero unauthenticated API calls or student/resource data exposure.

**Architectural & Contradiction Reconciliation**:
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Canonical auth links (`/login` and `/register`, NOT `/auth/login` or `/auth/register`)**: Aligns with Next.js App Router `(auth)` route-group resolution (`frontend/src/app/(auth)/login/page.tsx`, `frontend/src/app/(auth)/register/page.tsx`, `frontend/src/middleware.ts`).
  2. **Zero fake or unauthenticated DB statistics (`PROJECT_CONTEXT.md`, `SEC3`)**: Guests cannot browse resources or query `/api/v1/*` endpoints. Replaces the stub's live-count `"Statistics — placeholder"` with static platform-architecture highlights and the SEECS pilot baseline (`"SEECS Pilot"`, `"20+ Core Courses"`, `"ClamAV & SHA-256 Checked"`, `"5-Min Signed Links"`) without making backend HTTP requests or displaying fabricated live counters.
  3. **Coordinates cleanly with `frontend/src/middleware.ts` & `layout.tsx`**: `middleware.ts` permits unauthenticated visitors on `/` (`isLandingPath`), routes unverified sessions to `/login?verify=1`, incomplete profiles to `/onboarding`, and suspended accounts to `/profile?suspended=1`; if `middleware.ts` allows an active complete user onto `/` (or redirects them to `/dashboard`), keeping `page.tsx` a pure static Server Component guarantees sub-second TTFB (`PER2`) and clean `<main id="main-content">` skip-link compatibility with `frontend/src/app/layout.tsx`.
  4. **Applies NustVerse design tokens (`frontend/tailwind.config.ts`)**: Uses `brand-primary` (`#1E3A5F`), `brand-secondary` (`#2D7DD2`), `brand-accent` (`#F4A261`), `brand-surface` (`#F8F9FA`), `brand-text` (`#212529`), `rounded-card` (`12px`), `font-heading` (`Inter`), and `font-mono` (`JetBrains Mono`).

## Imports
- `import type { Metadata } from "next"`
- `import Link from "next/link"`
- `import { BookOpen, CheckCircle2, FileCheck2, Lock, Search, ShieldCheck, Upload } from "lucide-react"`

*(Server Component — **no** `"use client"` directive, **no** `createClient()` / `api.*` calls.)*

## Exports
```tsx
import type { Metadata } from "next";

export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "NustVerse — Academic Resource Platform for NUST Students",
  description:
    "Discover and share course-organized past papers, notes, and study materials verified for NUST students.",
};

export default function LandingPage(): React.JSX.Element;
```

Internal static data constants (module-scoped, not exported):
```ts
interface FeatureHighlight {
  title: string;
  description: string;
  badge: string;
}

const HOW_IT_WORKS_STEPS: ReadonlyArray<{ step: string; title: string; description: string }>;
const PLATFORM_PILLARS: ReadonlyArray<FeatureHighlight>;
const PILOT_HIGHLIGHTS: ReadonlyArray<{ label: string; value: string }>;
```

## Connections to Other Files
- Wrapped by `frontend/src/app/layout.tsx` (receives `Inter` / `JetBrains_Mono` CSS variables, light surface palette, and `#main-content` skip-link target).
- Styled with Tailwind theme tokens defined in `frontend/tailwind.config.ts`.
- Edge session handling coordinated by `frontend/src/middleware.ts` (allows unauthenticated `/` traffic; gates `/dashboard`, `/courses`, `/search`, `/contribute`, `/resources/*`, `/profile`, `/moderator`, `/admin`).
- Navigates visitors via `<Link>` to:
  - `/register` (`frontend/src/app/(auth)/register/page.tsx`) — `"Get Started"` / `"Create NUST Account"` primary CTA
  - `/login` (`frontend/src/app/(auth)/login/page.tsx`) — `"Sign In"` secondary CTA
  - *(Does **not** link guests directly to `/search` or `/resources/*`, respecting `PROJECT_CONTEXT.md` guest restriction).*

## Endpoints / Logic Owned
- **Public Navigation Header**:
  - Brand wordmark (`NustVerse`) linking to `/`.
  - Right-side auth CTAs: `"Sign In"` (`<Link href="/login">`) and `"Create Account"` (`<Link href="/register">`).
- **Main Content (`<main id="main-content">`)**:
  1. **Hero Section**: Headline highlighting NUST course-organized academic resources, concise subtitle explaining institutional email verification (`AUTH1`), and primary CTA buttons (`"Sign Up with NUST Email"` -> `/register`, `"Log In"` -> `/login`).
  2. **Pilot & Architecture Highlights Strip (`PILOT_HIGHLIGHTS`)**: Static informational tiles (e.g., `"SEECS Pilot Scope"`, `"ClamAV + Signature Scan"`, `"Peer-Moderated Queue"`, `"Private 5-Min Signed Links"`).
  3. **How It Works (3-Step Flow)**:
     - `01. Verify & Set Profile`: Sign up with an approved NUST email domain and select campus/school/programme/batch (`AUTH1`, `PROF1`).
     - `02. Find Course & Offering`: Search normalized course codes (`CS 330` / `cs330`), aliases, terms, and instructors (`CAT1–6`, `SRCH1–6`).
     - `03. Share Safely`: Upload files up to 25 MB or verified HTTPS links through automated antivirus/duplicate checks and programme moderation (`UPL1–8`, `CHK1–7`, `MOD1–7`).
  4. **Feature Pillars Grid (`PLATFORM_PILLARS`)**: Cards covering course-offering structure, weighted full-text + typo-tolerant search, antivirus & duplicate verification, scoped peer moderation, helpful votes/bookmarks/reports, and email/inbox notifications.
  5. **Footer**: Unofficial NUST student academic resource platform notice, SEECS pilot attribution, and links to `/login` and `/register`.
- **Zero Runtime Network Dependencies (`PER2`)**:
  - `export const dynamic = "force-static"` ensures Next.js pre-renders `/` as static HTML/RSC during `next build` (`frontend/Dockerfile` / `infra/docker/frontend.Dockerfile`), delivering instant response times with zero Supabase or backend latency.

## DB Tables & Columns Touched
- None; `/` makes zero database, Supabase GoTrue, or Kong API calls.

## Error Handling
- Because `/` executes no runtime network or cookie queries and exports `dynamic = "force-static"`, backend/Supabase outages cannot cause HTTP `500` errors on the landing page.
- Never embeds or reads server-only secrets or `NEXT_PUBLIC_*` keys directly.

## Config / Env Vars
- None consumed directly.

## Test Notes
- Component & build tests (`src/app/page.test.tsx` via Vitest + `@testing-library/react` and `next build`):
  - Renders `<main id="main-content">`, hero headline, 3-step workflow, feature cards, and footer.
  - Primary and secondary CTAs link strictly to `/register` and `/login` (never `/auth/register`, `/auth/login`, or unauthenticated `/search` browse shortcuts).
  - Performs zero `fetch` or Supabase client calls on render.
  - `cd frontend && npm run build` emits `/` as a statically prerendered (`○ Static`) route in `.next/standalone`.
