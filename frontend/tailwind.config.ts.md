# `frontend/tailwind.config.ts`

## Purpose
Tailwind CSS v3 configuration defining the NustVerse design system tokens, Google Font CSS-variable bindings, and content purge scan paths (`MNT1`, `MNT2`, `PER2`). Translates the Assignment 2 design system palette (`#1E3A5F` navy, `#2D7DD2` bright blue, `#F4A261` warm amber, `#F8F9FA` light surface, `#212529` ink), typography (`Inter` and `JetBrains Mono`), and card radius (`12px`) into utility classes consumed across all App Router pages and components without emitting unused CSS bloat.

**Architectural & Contradiction Reconciliation**:
- **Fixes 4 gaps and contradictions from the earlier thin stub**:
  1. **CSS Variable Font Bindings (`frontend/src/app/layout.tsx`)**: The earlier stub mapped `heading`/`body`/`mono` solely to static font names (`['Inter', 'sans-serif']`), ignoring the `next/font/google` CSS variables injected on `<html>` by `RootLayout` (`variable: "--font-inter"` and `variable: "--font-jetbrains-mono"`). `fontFamily` now binds `["var(--font-inter)", "Inter", "sans-serif"]` and `["var(--font-jetbrains-mono)", "JetBrains Mono", "monospace"]` so self-hosted build-time fonts apply with zero layout shift (`PER2`) and zero external font CDN calls.
  2. **Expanded `content` Scan Paths (`src/lib` & `src/hooks`)**: The earlier stub scanned only `src/app/**/*.{ts,tsx}` and `src/components/**/*.{ts,tsx}`. Extending `content` to also scan `./src/hooks/**/*.{ts,tsx}` and `./src/lib/**/*.{ts,tsx}` ensures utility class maps returned from shared helper modules are never tree-shaken away in production standalone builds.
  3. **Tailwind v3.4 + PostCSS Alignment (`frontend/package.json`)**: Explicitly types `const config: Config` from `"tailwindcss"` (v3.4.x paired with `postcss` and `autoprefixer` in `frontend/package.json`, `globals.css` `@tailwind base/components/utilities`), ensuring deterministic builds inside `infra/docker/frontend.Dockerfile`.
  4. **Brand & Surface Consistency (`frontend/src/app/layout.tsx`, `frontend/src/app/page.tsx`)**: Locks light-surface defaults (`brand-surface: #F8F9FA`, `brand-text: #212529`, `rounded-card: 12px`) rather than unconfigured dark-mode toggles (`darkMode: "class"` kept opt-in only if ever introduced).

## Imports
- `import type { Config } from "tailwindcss"`

## Exports
```ts
import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/hooks/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          primary: "#1E3A5F",   // Deep Navy — headers, primary actions, brand identity
          secondary: "#2D7DD2", // Bright Blue — interactive links, focus rings, active tabs
          accent: "#F4A261",    // Warm Amber — highlights, CTAs, attention badges
          surface: "#F8F9FA",   // Light Gray — default page canvas
          text: "#212529",      // Near Black — primary body typography
        },
      },
      fontFamily: {
        heading: ["var(--font-inter)", "Inter", "sans-serif"],
        body: ["var(--font-inter)", "Inter", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "JetBrains Mono", "monospace"],
      },
      borderRadius: {
        card: "12px",
      },
    },
  },
  plugins: [],
};

export default config;
```

## Connections to Other Files
- **Consumed at build time by**:
  - PostCSS / Tailwind compiler invoked by `next build` and `next dev` (`frontend/package.json`, `frontend/postcss.config.mjs`) processing `frontend/src/app/globals.css`.
  - `infra/docker/frontend.Dockerfile` and `frontend/Dockerfile` during the `builder` stage (`RUN npm run build`).
- **Font CSS variables supplied by**:
  - `frontend/src/app/layout.tsx` (`inter.variable` -> `--font-inter`, `jetbrainsMono.variable` -> `--font-jetbrains-mono`, and `<body className="min-h-screen bg-brand-surface text-brand-text font-body antialiased selection:bg-brand-secondary/20">`).
- **Design tokens consumed across UI pages and components**:
  - `frontend/src/app/page.tsx` (`brand-primary`, `brand-secondary`, `brand-accent`, `brand-surface`, `brand-text`, `rounded-card`, `font-heading`, `font-mono`)
  - `frontend/src/components/resource/ResourceCard.tsx` (`rounded-card`, `text-brand-primary`, `hover:text-brand-secondary`, brand surface/text utilities)
  - `frontend/src/components/layout/AppShell.tsx`, `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/components/search/SearchBar.tsx`, `frontend/src/components/search/SearchFilters.tsx`, `frontend/src/components/upload/UploadForm.tsx`, `frontend/src/components/resource/PreviewViewer.tsx`, `frontend/src/components/moderation/ModerationQueue.tsx`, `frontend/src/components/moderation/ReviewPanel.tsx`, and all App Router pages under `frontend/src/app/`.

## Endpoints / Logic Owned
- **Design System Token Mapping (Assignment 2)**:
  - `colors.brand.*`: generates `bg-brand-*`, `text-brand-*`, `border-brand-*`, and `ring-brand-*` utilities with opacity modifiers (e.g., `selection:bg-brand-secondary/20`).
  - `fontFamily.{heading,body,mono}`: generates `font-heading`, `font-body`, and `font-mono` (used for normalized course codes like `CS 330`, SHA-256 digests, and timestamps).
  - `borderRadius.card`: generates `rounded-card` (`12px`) for resource, dashboard, moderation, and admin cards.
- **Zero-Runtime CSS Tree-Shaking (`PER2`)**:
  - Scans only `frontend/src/{app,components,hooks,lib}/**/*` (explicitly excluding `node_modules` and `.next`) so production CSS emitted into `.next/static/css/` stays minimal for fast 4G page loads (`PER2 <= 3s`).

## DB Tables & Columns Touched
- None (build-time CSS design-token configuration only).

## Error Handling
- Missing or misconfigured `content` paths silently omit utility classes from the compiled CSS bundle; keeping `./src/{app,components,hooks,lib}/**/*.{js,ts,jsx,tsx,mdx}` prevents missing styles in production standalone containers.
- TypeScript compilation (`tsc --noEmit`) validates conformance to `import type { Config } from "tailwindcss"`, catching invalid theme key shapes before `next build`.
- Providing explicit fallback stacks (`"Inter", "sans-serif"` and `"JetBrains Mono", "monospace"`) guarantees readable rendering even if `next/font` variables are absent in isolated Vitest DOM tests.

## Config / Env Vars
- None read directly (evaluated at build time by Tailwind/PostCSS during `next dev` / `next build`).

## Test Notes
- **Typecheck & CSS build verification (`MNT2`)**:
  - `cd frontend && npm run typecheck` validates `frontend/tailwind.config.ts` against `tailwindcss` `Config` types with exit code `0`.
  - `cd frontend && npm run build` emits `.next/static/css/*.css` containing compiled selectors for `.bg-brand-surface`, `.text-brand-primary`, `.rounded-card`, `--font-inter`, and `--font-jetbrains-mono`.
- **Unit config inspection (Vitest)**:
  - Verify `tailwindConfig.theme.extend.colors.brand` matches exact hex values (`#1E3A5F`, `#2D7DD2`, `#F4A261`, `#F8F9FA`, `#212529`), `borderRadius.card === "12px"`, and `fontFamily.body[0] === "var(--font-inter)"`.
