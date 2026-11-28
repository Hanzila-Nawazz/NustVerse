# `frontend/next.config.ts`

## Purpose
Next.js 15 App Router build, runtime, security-header, and image configuration for the NustVerse web frontend (`PER2`, `RES1`, `UPL4`, `SEC1`, `SEC5`, `SEC6`, `MNT2`). Configures standalone output bundling for minimal Docker production images (`infra/docker/frontend.Dockerfile`), prevents signed storage URL proxying via `images.unoptimized: true`, attaches strict Content-Security-Policy and browser security headers aligned with `<PreviewViewer />` (`<iframe>` PDFs, `<img>` previews, and direct browser presigned `PUT` uploads), and provides safe optional `/api/v1/*` local dev rewrites.

**Architectural & Contradiction Reconciliation**:
- **Fixes 4 contradictions from the earlier thin stub**:
  1. **Replaces non-existent `KONG_URL` with `INTERNAL_API_URL` (`client.ts.md`, `frontend.Dockerfile.md`)**: `frontend/src/lib/api/client.ts` and `infra/docker/frontend.Dockerfile` use `INTERNAL_API_URL` (server-to-Kong) and `NEXT_PUBLIC_API_URL` (browser-to-Kong, `/api/v1/*`), never `KONG_URL`. Furthermore, unconditionally returning `destination: "${process.env.KONG_URL}/api/:path*"` produced invalid `"undefined/api/..."` rewrites whenever the env var was unset. `rewrites()` now reads `process.env.INTERNAL_API_URL` (falling back to `process.env.KONG_URL`) and returns `[]` when unset, proxying `/api/v1/:path*` only in local dev setups that need same-origin proxying.
  2. **Adds `images.unoptimized: true` & Azure Blob host patterns (`PreviewViewer.tsx.md`, `frontend.Dockerfile.md`)**: `PreviewViewer.tsx` renders native `<img>` tags for short-lived presigned clean-bucket JPG/PNG previews (`<= 5 min` TTL) and `frontend.Dockerfile` excludes `.next/cache` from the non-root standalone runtime stage. Setting `images: { unoptimized: true, remotePatterns: [...] }` prevents Next.js `/_next/image` from breaking AWS SigV4 / Azure SAS signatures or attempting cache writes inside a read-only/minimal container, and adds `*.blob.core.windows.net` alongside `*.supabase.co`, `127.0.0.1`, `localhost`, and `minio`.
  3. **Adds Content-Security-Policy & security headers (`PreviewViewer.tsx.md`, `SEC1`, `SEC6`)**: `PreviewViewer.tsx.md` explicitly relies on `next.config.ts` CSP `frame-src` and `img-src` permitting `<storageOrigin>` for clean PDF `<iframe>` previews and image rendering, alongside `connect-src` permitting `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, and presigned quarantine storage origins for direct browser `PUT` uploads (`UPL4`).
  4. **Adds `poweredByHeader: false` & `reactStrictMode: true`**: Hardens HTTP responses (`SEC`) and catches hook/effect issues during development.

## Imports
- `import type { NextConfig } from "next"`

## Exports
```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = { ... };

export default nextConfig;
```

Internal helpers:
```ts
function originFromUrl(raw?: string): string | null;
function buildContentSecurityPolicy(): string;
```

## Connections to Other Files
- Consumed by `next build` and `next start` (`.next/standalone/server.js`) declared in `frontend/package.json` and built by `infra/docker/frontend.Dockerfile` (and `frontend/Dockerfile`).
- Aligns `connect-src` / `rewrites()` with `frontend/src/lib/api/client.ts` (`NEXT_PUBLIC_API_URL`, `INTERNAL_API_URL`, and direct `uploadFileToPresignedUrl` `PUT`s).
- Aligns `connect-src` with `frontend/src/lib/supabase/client.ts` and `frontend/src/lib/supabase/server.ts` (`NEXT_PUBLIC_SUPABASE_URL`).
- Aligns `images.unoptimized: true` and CSP `frame-src` / `img-src` with `frontend/src/components/resource/PreviewViewer.tsx` (`<iframe>` PDF and `<img>` PNG/JPG signed previews).
- Coordinates production `/api/v1/*` routing with Kong Gateway (`infra/kong/kong.yml`).

## Endpoints / Logic Owned
- **Standalone Output Mode (`output: "standalone"`)**:
  - Emits `.next/standalone/server.js` with traced production dependencies, allowing `infra/docker/frontend.Dockerfile` (`node:24-alpine`, non-root `USER 10001:10001`) to omit `devDependencies` and full `node_modules`.
- **Image Optimization Policy (`images`)**:
  - `unoptimized: true` (prevents `/_next/image` server-side fetching/caching of private presigned URLs or static assets in non-root containers).
  - `remotePatterns`: permits `https://*.supabase.co`, `https://*.blob.core.windows.net`, `http://127.0.0.1:9000`, `http://localhost:9000`, and `http://minio:9000` if any component passes remote URLs.
- **Conditional Local Dev Rewrites (`async rewrites()`)**:
  - Reads `const internalApi = (process.env.INTERNAL_API_URL || process.env.KONG_URL || "").replace(/\/+$/, "")`.
  - Returns `[]` when empty (production AKS Ingress / Kong routes `/api/v1/*` directly before hitting Next.js) or when `process.env.NEXT_ENABLE_API_REWRITE !== "true"` if `client.ts` hits `NEXT_PUBLIC_API_URL` directly; when enabled in dev, rewrites `{ source: "/api/v1/:path*", destination: `${internalApi}/api/v1/:path*` }`.
- **Security Headers (`async headers()`, `SEC1`, `SEC6`)**:
  - Applied to `source: "/(.*)"`:
    - `X-Content-Type-Options: nosniff`
    - `X-Frame-Options: SAMEORIGIN`
    - `Referrer-Policy: strict-origin-when-cross-origin`
    - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
    - `Content-Security-Policy` built from `buildContentSecurityPolicy()`:
      - `default-src 'self'`
      - `base-uri 'self'`
      - `frame-ancestors 'self'`
      - `object-src 'none'`
      - `script-src 'self' 'unsafe-inline'` *(plus `'unsafe-eval'` only when `NODE_ENV === "development"` for Next.js React Refresh)*
      - `style-src 'self' 'unsafe-inline'`
      - `img-src 'self' data: blob: <storageOrigins> https://*.blob.core.windows.net https://*.supabase.co` *(plus `http://127.0.0.1:9000 http://localhost:9000` when `NEXT_PUBLIC_APP_ENV !== "production"`)*
      - `frame-src 'self' blob: <storageOrigins> https://*.blob.core.windows.net` *(plus `http://127.0.0.1:9000 http://localhost:9000` in non-prod so `<PreviewViewer />` PDF `<iframe>` previews render cleanly)*
      - `connect-src 'self' <apiOrigin> <supabaseOrigin> <storageOrigins> https://*.supabase.co https://*.blob.core.windows.net` *(plus `http://127.0.0.1:* http://localhost:*` in local dev)*
- **Additional Settings**:
  - `poweredByHeader: false`
  - `reactStrictMode: true`

## DB Tables & Columns Touched
- None (build-time and HTTP-response framework configuration only).

## Error Handling
- `originFromUrl` wraps `new URL(raw)` in `try/catch` and returns `null` if a build-time URL env var is empty or malformed so `next build` never crashes parsing an optional URL override.
- `rewrites()` never interpolates `undefined` into route destination patterns (`next build` rejects invalid rewrite destinations that do not start with `/` or `http(s)://`).

## Config / Env Vars
- `NODE_ENV` (`development` | `production`)
- `NEXT_PUBLIC_APP_ENV` (`local` | `staging` | `production`)
- `NEXT_PUBLIC_API_URL` (optional origin added to CSP `connect-src`, e.g., `http://127.0.0.1:8000` or `https://api.nustverse.example`)
- `NEXT_PUBLIC_SUPABASE_URL` (optional origin added to CSP `connect-src`, e.g., `http://127.0.0.1:54321` or `https://<project>.supabase.co`)
- `NEXT_PUBLIC_STORAGE_ORIGIN` (optional explicit origin for MinIO/Azure Blob SAS presigned URLs added to CSP `img-src`, `frame-src`, and `connect-src`, e.g., `http://127.0.0.1:9000`)
- `INTERNAL_API_URL` (optional server-only Kong base URL used by `rewrites()` when `NEXT_ENABLE_API_REWRITE=true`; never exposed via `NEXT_PUBLIC_*`)
- `NEXT_ENABLE_API_REWRITE` (`"true"` | `"false"`, default `"false"`)

## Test Notes
- **Build verification (`MNT2`)**:
  - `cd frontend && npm run build` emits `.next/standalone/server.js` without `Invalid next.config.ts` or `"undefined/api"` rewrite errors even when `INTERNAL_API_URL` and `KONG_URL` are unset.
- **Header & preview CSP verification**:
  - Start standalone build and verify `curl -I http://127.0.0.1:3000/` returns `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Content-Security-Policy` containing `frame-src` and `img-src` origins matching `NEXT_PUBLIC_STORAGE_ORIGIN` / `*.blob.core.windows.net` and `connect-src` matching `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SUPABASE_URL`.
  - Verify `images.unoptimized === true` prevents `/_next/image` URL rewriting on signed `<img>` previews in `<PreviewViewer />`.
