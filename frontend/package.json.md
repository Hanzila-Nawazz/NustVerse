# `frontend/package.json`

## Purpose
npm package manifest for the NustVerse Next.js 15 TypeScript web application (`MNT1`, `MNT2`, `PER2`, `AUTH1-4`, `UPL4`, `SRCH1-9`). Declares runtime framework/UI/auth/query dependencies, Tailwind CSS v3 + TypeScript + ESLint + Vitest tooling, build/test scripts aligned with Docker multi-stage standalone builds (`frontend/Dockerfile`, `infra/docker/frontend.Dockerfile`), and Node.js engine constraints matching the repository baseline.

**Architectural & Contradiction Reconciliation**:
- **Fixes 4 gaps and contradictions from the earlier thin stub**:
  1. **Adds missing test & typecheck tooling (`Vitest`, `@testing-library/react`, `typecheck`, `test`)**: Nearly every reviewed blueprint under `frontend/src/**/*.md` (e.g., `layout.tsx.md`, `client.ts.md`, `middleware.ts.md`, `useSearch.ts.md`, `ResourceCard.tsx.md`, `SearchBar.tsx.md`, `UploadForm.tsx.md`, `admin/page.tsx.md`) specifies `typecheck` (`tsc --noEmit`) and Vitest + `@testing-library/react` + `jsdom` unit/component tests, which were absent from the thin stub's `devDependencies` and `scripts`.
  2. **Removes unused `zod` and `react-hook-form` runtime dependencies (`PER2`)**: Across all reviewed frontend pages and components (`register`, `login`, `onboarding`, `profile`, `contribute`, `UploadForm`, `SearchFilters`, `admin`), validation uses lightweight explicit TypeScript functions and controlled React state (`useState`) to keep client JS bundles lean (`<= 3s` 4G page loads per `PER2`). Neither `zod` nor `react-hook-form` is imported anywhere in `frontend/src/*`.
  3. **Aligns Node.js, Next.js 15, React 19, and Tailwind v3 versions**: Matches `"node": ">=22.0.0"` (`package.json` root uses `>=22`, `DATABASE_PROGRESS.md` records `Node.js 24.15.0` / `npm 11.12.1`, and `infra/docker/frontend.Dockerfile` uses `node:24-alpine`), Next.js `15.x` (`next.config.ts`, async `cookies()`, `<Suspense>` around `useSearchParams()`), React `19.x` (`React.JSX.Element` annotations across all blueprints), and Tailwind `3.4.x` (`frontend/tailwind.config.ts` `Config` + `postcss` + `autoprefixer`).
  4. **Standalone runtime compatibility (`infra/docker/frontend.Dockerfile`)**: `npm run build` compiles `.next/standalone/server.js` (per `output: "standalone"` in `frontend/next.config.ts`), so production containers only need `node server.js` without shipping `devDependencies`.

## Imports / Package Manifest Definition
```json
{
  "name": "nustverse-frontend",
  "version": "0.1.0",
  "private": true,
  "engines": {
    "node": ">=22.0.0",
    "npm": ">=10.0.0"
  },
  "scripts": {
    "dev": "next dev --turbopack",
    "build": "next build",
    "start": "next start",
    "lint": "next lint",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest"
  },
  "dependencies": {
    "@supabase/ssr": "^0.5.2",
    "@supabase/supabase-js": "^2.49.0",
    "@tanstack/react-query": "^5.66.0",
    "clsx": "^2.1.1",
    "lucide-react": "^0.475.0",
    "next": "^15.2.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "tailwind-merge": "^2.6.0"
  },
  "devDependencies": {
    "@eslint/eslintrc": "^3.2.0",
    "@testing-library/jest-dom": "^6.6.3",
    "@testing-library/react": "^16.2.0",
    "@testing-library/user-event": "^14.6.0",
    "@types/node": "^22.13.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.3.4",
    "autoprefixer": "^10.4.20",
    "eslint": "^9.20.0",
    "eslint-config-next": "^15.2.0",
    "jsdom": "^26.0.0",
    "postcss": "^8.5.1",
    "prettier": "^3.5.0",
    "tailwindcss": "^3.4.17",
    "typescript": "^5.7.3",
    "vitest": "^3.0.6"
  }
}
```
*(Exact resolved versions and cryptographic integrity hashes are pinned in `frontend/package-lock.json` and installed deterministically with `npm ci`.)*

## Exports / Dependency & Script Map
| Package / Script | Consumer Files | Role |
|---|---|---|
| `next` | `next.config.ts`, `src/middleware.ts`, `src/app/**/page.tsx`, `src/app/layout.tsx` | App Router SSR/SSG, `next/font/google`, `next/navigation`, `output: "standalone"` |
| `react`, `react-dom` | All `src/app/**/*.tsx`, `src/components/**/*.tsx`, `src/hooks/*.ts` | UI rendering (`React.JSX.Element`) |
| `@supabase/ssr` | `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/middleware.ts` | Cookie-backed browser/server/edge Supabase Auth sessions (`AUTH3`, `AUTH4`) |
| `@supabase/supabase-js` | `src/lib/supabase/client.ts` | Typed `Session`, `User`, `AuthChangeEvent` GoTrue auth contracts |
| `@tanstack/react-query` | `src/app/layout.tsx` (`QueryProvider`), `src/hooks/useSearch.ts`, `src/hooks/useResource.ts` | Client query caching, abortable search fetches, `keepPreviousData`, selective retry suppression |
| `lucide-react` | All UI components and pages under `src/components/` & `src/app/` | Consistent lightweight SVG icon set |
| `clsx`, `tailwind-merge` | Shared UI class-merging helpers (e.g. `cn(...)`) | Conflict-free conditional Tailwind class composition |
| `tailwindcss`, `postcss`, `autoprefixer` | `frontend/tailwind.config.ts`, `frontend/postcss.config.mjs`, `src/app/globals.css` | Design-system token compilation (`brand-*`, `rounded-card`, `font-*`) |
| `vitest`, `@testing-library/react`, `@testing-library/jest-dom`, `@testing-library/user-event`, `@vitejs/plugin-react`, `jsdom` | `frontend/src/**/*.test.{ts,tsx}` | Unit and component test runner (`npm run test`) |
| `typescript`, `eslint`, `eslint-config-next`, `prettier` | CI & local lint/typecheck (`MNT2`) | Static type safety (`npm run typecheck`) and lint gates (`npm run lint`) |

## Connections to Other Files
- Locked by `frontend/package-lock.json` (kept separate from the repo-root `package.json`, which pins `supabase` CLI `3.4.0` for database workflows).
- Installed and built by `infra/docker/frontend.Dockerfile` (`COPY frontend/package.json frontend/package-lock.json ./`, `RUN npm ci --no-audit --no-fund`, `RUN npm run build`) and `frontend/Dockerfile`.
- Configures TypeScript, ESLint, PostCSS/Tailwind (`frontend/tailwind.config.ts`), Next.js (`frontend/next.config.ts`), and Vitest across all files under `frontend/src/`.

## Endpoints / Logic Owned
- **Deterministic Dependency & Lockfile Discipline**:
  - Keeping `frontend/package.json` isolated from root `package.json` prevents Supabase CLI / Docker DB tooling from entering frontend builds and allows `infra/docker/frontend.Dockerfile` to cache `npm ci` cleanly when only `frontend/src/` changes.
- **CI Quality Gates (`MNT2`)**:
  - `npm run lint` (`next lint`), `npm run typecheck` (`tsc --noEmit`), `npm run test` (`vitest run`), and `npm run build` (`next build`) provide the complete frontend CI verification pipeline before merging PRs.
- **Heavy Client Library Exclusion (`PER2`)**:
  - Deliberately omits heavy PDF rendering libraries (`pdfjs-dist` — handled by native browser `<iframe>` in `PreviewViewer.tsx`), unused form/schema abstractions (`zod`, `react-hook-form`), and server-only DB/storage SDKs (`pg`, `@azure/storage-blob`).

## DB Tables & Columns Touched
- None directly (npm package manifest only).

## Error Handling
- Lockfile drift between `frontend/package.json` and `frontend/package-lock.json` fails `npm ci` immediately during Docker/CI builds (`exit 1`), preventing unpinned transitive upgrades.
- Unpinned or missing `engines.node` guardrails are caught when deploying on older runtimes (`< Node 22`).
- Strict TypeScript (`tsconfig.json` `strict: true`) causes `npm run typecheck` to fail fast on broken DTO contracts (`frontend/src/lib/api/types.ts`).

## Config / Env Vars
- `NEXT_TELEMETRY_DISABLED=1` (set during `npm run build` in `frontend/Dockerfile` / `infra/docker/frontend.Dockerfile`)
- Public build/runtime `NEXT_PUBLIC_*` vars and server-only `INTERNAL_API_URL` are documented in `frontend/next.config.ts.md` and `infra/docker/frontend.Dockerfile.md`.

## Test Notes
- **Dependency, Type, Lint, Test & Build Verification (`MNT2`)**:
  - `cd frontend && npm ci` completes deterministically with exit `0`.
  - `cd frontend && npm run lint && npm run typecheck && npm run test` executes ESLint, `tsc --noEmit`, and all Vitest `*.test.{ts,tsx}` suites cleanly.
  - `cd frontend && npm run build` exits `0` and emits `.next/standalone/server.js`.
