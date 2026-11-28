# `infra/docker/frontend.Dockerfile`

## Purpose
Multi-stage Dockerfile building a minimal, non-root Next.js 15 (`output: "standalone"`) production container image for the NustVerse web frontend (`PROJECT_CONTEXT.md`, `MNT1`, `MNT2`, `PER2`, `SEC8`). Separates deterministic dependency installation (`deps`), production bundle compilation (`builder`), and stripped standalone execution (`runtime`) so images stay lean, omit `devDependencies` and server-only secrets, and satisfy Kubernetes `runAsNonRoot` security policies.

**Architectural & Contradiction Reconciliation**:
- **Adds missing `NEXT_PUBLIC_STORAGE_ORIGIN` build arg (`next.config.ts.md`, `docker-compose.yml.md`, `.env.example.md`)**: `frontend/next.config.ts` bakes `NEXT_PUBLIC_STORAGE_ORIGIN` into the `Content-Security-Policy` (`frame-src`, `img-src`, `connect-src`) at `npm run build` time so `<PreviewViewer />` (`<iframe>` PDFs / `<img>` previews) and direct browser `PUT` uploads (`UploadForm`) work in MinIO and Azure Blob environments.
- **Unambiguous build context (`repo root .`)**: `infra/docker/frontend.Dockerfile` uses the repository root `.` as build context (`COPY frontend/package.json ...`, `COPY frontend/ ./`) for CI/AKS builds, whereas `frontend/Dockerfile` mirrors these stages for `infra/docker-compose.yml` (`context: ../frontend`).
- **Route probe accuracy (`middleware.ts.md`)**: `/` is the public landing page (`200 OK`), so `HEALTHCHECK` against `http://127.0.0.1:3000/` expects `200 OK` without triggering auth redirects.

## Imports / Base Images & Dependencies
- **Base image (`deps`, `builder`, `runtime`)**: `node:24-alpine` (aligns with `Node.js 24.15.0` / `npm 11.12.1` in `DATABASE_PROGRESS.md` and `engines.node >= 22.0.0` in `frontend/package.json`).
- **OS packages (`deps` stage)**: `libc6-compat` (required on Alpine musl for Next.js SWC / native prebuilds).
- **Build context**: repository root `.` (reading `frontend/package.json`, `frontend/package-lock.json`, and `frontend/`).
- **Application dependencies**: `next`, `react`, `react-dom`, `@supabase/ssr`, `@supabase/supabase-js`, `@tanstack/react-query`, `lucide-react`, `tailwindcss` (`frontend/package.json`).

## Exports (Build Arguments, Stages & Runtime Entrypoint)
```dockerfile
# syntax=docker/dockerfile:1

ARG NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
ARG NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STORAGE_ORIGIN=http://127.0.0.1:9000
ARG NEXT_PUBLIC_APP_ENV=local
ARG VERSION=dev

# Stage 1: deps — deterministic dependency install
FROM node:24-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

# Stage 2: builder — compile Next.js standalone bundle
FROM node:24-alpine AS builder
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STORAGE_ORIGIN
ARG NEXT_PUBLIC_APP_ENV
ARG VERSION
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL} \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=${NEXT_PUBLIC_SUPABASE_ANON_KEY} \
    NEXT_PUBLIC_STORAGE_ORIGIN=${NEXT_PUBLIC_STORAGE_ORIGIN} \
    NEXT_PUBLIC_APP_ENV=${NEXT_PUBLIC_APP_ENV} \
    NEXT_PUBLIC_APP_VERSION=${VERSION}
COPY --from=deps /app/node_modules ./node_modules
COPY frontend/ ./
RUN npm run build

# Stage 3: runtime — minimal non-root standalone server
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 10001 nustverse \
 && adduser -S -D -H -u 10001 -G nustverse -s /sbin/nologin nustverse
COPY --from=builder --chown=10001:10001 /app/public ./public
COPY --from=builder --chown=10001:10001 /app/.next/standalone ./
COPY --from=builder --chown=10001:10001 /app/.next/static ./.next/static
USER 10001:10001
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:3000/" >/dev/null || exit 1
CMD ["node", "server.js"]
```

## Connections to Other Files
- Consumes `frontend/package.json` (`npm ci`, `npm run build`) and `frontend/next.config.ts` (`output: "standalone"` producing `.next/standalone/server.js`, `images.unoptimized: true`, CSP headers).
- Mirrors `frontend/Dockerfile` used by `infra/docker-compose.yml` (`127.0.0.1:3000 -> 3000`, `INTERNAL_API_URL=http://kong:8000`).
- Communicates at runtime with Kong Gateway (`infra/kong/kong.yml` via `NEXT_PUBLIC_API_URL` / `INTERNAL_API_URL`), Supabase Auth (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`), and direct presigned object storage (`NEXT_PUBLIC_STORAGE_ORIGIN`).
- Deployed and autoscaled in AKS UAE North via `infra/k8s/keda-and-hpa.yml` (`HorizontalPodAutoscaler` min `2` / max `6`, `PodDisruptionBudget` `minAvailable: 1`).

## Endpoints / Logic Owned
- **Layer Caching (`deps` -> `builder`)**:
  - Copies only `frontend/package.json` and `frontend/package-lock.json` before `npm ci --no-audit --no-fund` so edits under `frontend/src/` reuse cached `node_modules`.
- **Standalone Runtime Pruning (`runtime`)**:
  - Copies only `public/`, `.next/standalone/`, and `.next/static/` into `runtime`, stripping `src/`, TypeScript tooling, `devDependencies`, `.next/cache`, and `npm` caches.
- **Public-Only Build Boundary (`SEC8`, `AGENTS.md`)**:
  - Only browser-safe `NEXT_PUBLIC_*` arguments enter the `builder` stage (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_STORAGE_ORIGIN`, `NEXT_PUBLIC_APP_ENV`).
  - Never accepts or embeds `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `SMTP_PASS`, or `SUPABASE_AUTH_HOOK_SECRET`; `.dockerignore` excludes local `.env*` files from `COPY frontend/ ./`.
- **Non-Root Security**:
  - Executes `node server.js` as UID/GID `10001:10001` (`nustverse`), matching `infra/docker/service.Dockerfile` and Kubernetes PodSecurity `restricted` requirements (`runAsNonRoot: true`, `allowPrivilegeEscalation: false`).

## DB Tables & Volumes Touched
- None; the frontend holds zero direct PostgreSQL credentials and communicates solely with Kong (`/api/v1/*`) and Supabase GoTrue (`AUTH4`, `SEC3`).

## Error Handling
- Lockfile drift (`package.json` vs `package-lock.json`) fails `npm ci` immediately during `deps` (`exit 1`).
- TypeScript, ESLint, or missing `output: "standalone"` issues fail `npm run build` in `builder` (`exit 1`).
- `HEALTHCHECK` marks the container unhealthy if `node server.js` fails to bind `0.0.0.0:3000` or crashes on SSR startup (`/` fails to return `200`).

## Config / Env Vars
- **Build-time `ARG`s**:
  - `NEXT_PUBLIC_API_URL` (default `http://127.0.0.1:8000`)
  - `NEXT_PUBLIC_SUPABASE_URL` (default `http://127.0.0.1:54321`)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (required for Auth client initialization)
  - `NEXT_PUBLIC_STORAGE_ORIGIN` (default `http://127.0.0.1:9000`; set to Azure Blob account origin `https://<account>.blob.core.windows.net` in production)
  - `NEXT_PUBLIC_APP_ENV` (`local` | `staging` | `production`)
  - `VERSION` (default `dev`, exposed as `NEXT_PUBLIC_APP_VERSION`)
- **Runtime `ENV`**:
  - `NODE_ENV=production`, `NEXT_TELEMETRY_DISABLED=1`, `PORT=3000`, `HOSTNAME=0.0.0.0`
  - Optional server-side runtime override (injected by Compose/K8s, not baked into image): `INTERNAL_API_URL` (e.g., `http://kong:8000`) and `NEXT_ENABLE_API_REWRITE` (`false`).

## Test Notes
- **CI build verification (`MNT2`)**:
  - `docker build -f infra/docker/frontend.Dockerfile --build-arg NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 --build-arg NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=test-anon-key --build-arg NEXT_PUBLIC_STORAGE_ORIGIN=http://127.0.0.1:9000 .` exits `0`.
- **Runtime verification**:
  - `docker run --rm --entrypoint id <image>` outputs `uid=10001(nustverse) gid=10001(nustverse)`.
  - `GET http://127.0.0.1:3000/` returns `200 OK` with `Content-Security-Policy` including `NEXT_PUBLIC_STORAGE_ORIGIN`, and `GET http://127.0.0.1:3000/dashboard` (unauthenticated) returns `307` -> `/login?next=%2Fdashboard`.
  - Inspect image layers to verify `.env*`, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `devDependencies` are absent.
