# `frontend/Dockerfile`

## Purpose
Multi-stage Docker build producing a minimal, non-root Next.js 15 (`output: "standalone"`) production container image for the NustVerse web frontend (`PROJECT_CONTEXT.md`, `PER2`, `RES1`, `UPL4`, `SEC1`, `SEC6`, `SEC8`, `MNT1`, `MNT2`). Separates OS/npm dependency installation, production bundle compilation, and runtime execution so the final image excludes `src/`, `devDependencies`, `.env*`, and build-tool caches, runs as unprivileged UID/GID `10001`, and passes Docker/Kubernetes health probes on port `3000`.

**Architectural & Contradiction Reconciliation**:
- **Aligns with `infra/docker/frontend.Dockerfile.md`, `frontend/next.config.ts.md`, and `frontend/package.json.md`**:
  1. **Fixes `root` runtime execution & missing `HOSTNAME`/`HEALTHCHECK` (`SEC8`)**: The earlier thin stub ran as `root` in `runner`, omitted `HOSTNAME=0.0.0.0` (risking loopback-only binding inside containers), omitted `libc6-compat` in `deps` (needed on Alpine musl for Next.js SWC / sharp prebuilds), and omitted a Docker `HEALTHCHECK`. The updated spec matches `infra/docker/frontend.Dockerfile` with `UID/GID 10001:10001` (`nustverse`), `--chown=10001:10001`, `HOSTNAME=0.0.0.0`, `PORT=3000`, and `wget` health probing on `http://127.0.0.1:3000/`.
  2. **Fixes false claim about `"JWT secret"` runtime env var (`SEC3`, `SEC8`)**: The earlier stub claimed *"Other secrets (backend URLs, JWT secret) are runtime env vars — never baked into the image."* The Next.js frontend **never** holds `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `SUPABASE_AUTH_HOOK_SECRET`, or `SMTP_PASS`. JWT validation is performed by Kong (`infra/kong/plugins/jwt.yml`) and the Go microservices (`services/pkg/middleware/auth.go`). The only optional server-side runtime env var is `INTERNAL_API_URL` (e.g., `http://kong:8000`) plus optional `NEXT_ENABLE_API_REWRITE`.
  3. **Adds build-time `NEXT_PUBLIC_*` `ARG`/`ENV` declarations (`next.config.ts.md`, `client.ts.md`)**: Declares `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_STORAGE_ORIGIN`, `NEXT_PUBLIC_APP_ENV`, and `VERSION` in `builder` so Next.js 15 compiles the browser bundle and Content-Security-Policy (`connect-src`, `frame-src`, `img-src`) deterministically.
  4. **Build context distinction (`frontend/` vs repo root `.`)**: `frontend/Dockerfile` expects `./frontend` as its Docker build context (`COPY package.json package-lock.json ./`, matching `infra/docker-compose.yml` `context: ../frontend`), whereas `infra/docker/frontend.Dockerfile` expects repo root `.` (`COPY frontend/package.json ...`). Both produce identical runtime layers and non-root execution semantics.

## Imports / Base Images & Dependencies
- **Base image (`deps`, `builder`, `runtime`)**: `node:24-alpine` (aligns with `Node.js 24.15.0` / `npm 11.12.1` verified in `DATABASE_PROGRESS.md` and `engines.node: ">=22.0.0"` in `frontend/package.json`).
- **System packages (`deps` stage)**: `libc6-compat` (required by Alpine musl for Next.js SWC native bindings).
- **Build context**: `./frontend` (containing `package.json`, `package-lock.json`, `next.config.ts`, `tailwind.config.ts`, `tsconfig.json`, `public/`, and `src/`).
- **Application dependencies**: locked in `frontend/package-lock.json` (`next`, `react`, `react-dom`, `@supabase/ssr`, `@supabase/supabase-js`, `@tanstack/react-query`, `lucide-react`, `clsx`, `tailwind-merge`, Tailwind CSS v3).

## Exports (Build Arguments, Stages & Runtime Entrypoint)
```dockerfile
# syntax=docker/dockerfile:1

ARG NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
ARG NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_STORAGE_ORIGIN=http://127.0.0.1:9000
ARG NEXT_PUBLIC_APP_ENV=local
ARG VERSION=dev

# Stage 1: deps — deterministic npm dependency installation
FROM node:24-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Stage 2: builder — compile Next.js standalone production bundle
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
COPY . .
RUN npm run build

# Stage 3: runtime — minimal non-root standalone HTTP server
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
- Built by the `frontend` service in `infra/docker-compose.yml` (`build.context: ../frontend`, `dockerfile: Dockerfile`, mapped to `127.0.0.1:3000 -> 3000`).
- Mirrors `infra/docker/frontend.Dockerfile` (`infra/docker/frontend.Dockerfile.md`), which uses repo root `.` as build context for CI/CD pipelines.
- Consumes `frontend/package.json` and `frontend/package-lock.json` (`npm ci`, `npm run build`).
- Relies on `output: "standalone"` and `images.unoptimized: true` in `frontend/next.config.ts` so `.next/standalone/server.js` runs self-contained without `.next/cache` writes or full `node_modules`.
- Injected `NEXT_PUBLIC_*` and runtime `INTERNAL_API_URL` values are read by `frontend/src/lib/api/client.ts`, `frontend/src/lib/supabase/client.ts`, `frontend/src/lib/supabase/server.ts`, `frontend/src/middleware.ts`, and `frontend/next.config.ts`.
- Scaled in AKS UAE North by `infra/k8s/keda-and-hpa.yml` (`HorizontalPodAutoscaler` `minReplicas: 2`, `maxReplicas: 6`, `PodDisruptionBudget` `minAvailable: 1`).

## Endpoints / Logic Owned
- **Layer Caching (`deps` -> `builder`)**:
  - Copies `package.json` and `package-lock.json` before copying `src/` and `public/`, allowing source-only edits to reuse cached `node_modules`.
- **Standalone Asset Pruning (`builder` -> `runtime`)**:
  - Emits only `.next/standalone`, `.next/static`, and `public/`, stripping TypeScript sources, Vitest/ESLint `devDependencies`, and npm caches (~150–200 MB image size).
- **Non-Root Container Security (`SEC8`)**:
  - Drops root privileges to UID/GID `10001:10001` (`nustverse`), compatible with Kubernetes `runAsNonRoot: true`, `allowPrivilegeEscalation: false`, and `readOnlyRootFilesystem: true`.
  - Binds `HOSTNAME=0.0.0.0` on port `3000` so Docker bridge and AKS Ingress/Service probes reach `server.js` cleanly.
- **Health Probe Contract (`REL1`)**:
  - `HEALTHCHECK` invokes `wget -qO- "http://127.0.0.1:3000/"` every `15s` with `3s` timeout (`start-period=15s`, `retries=3`).

## DB Tables & Columns Touched
- None; the frontend container has zero direct PostgreSQL, Redis, NATS, or storage credentials and communicates strictly over HTTP with Kong (`/api/v1/*`) and Supabase Auth.

## Error Handling
- Lockfile drift (`package.json` vs `package-lock.json`) fails `npm ci --no-audit --no-fund` immediately (`exit 1`).
- TypeScript or Next.js build errors fail `RUN npm run build` (`exit 1`) during CI image builds.
- Missing `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `builder` produces malformed client bundles/CSP policies — CI and `docker compose` builds must pass non-empty public Supabase config args.
- If `node server.js` crashes or fails to bind `:3000`, `HEALTHCHECK` fails after 3 retries (`unhealthy`), triggering container restart.

## Config / Env Vars
- **Build-time `ARG`s (browser-safe public values only)**:
  - `NEXT_PUBLIC_API_URL` (default `http://127.0.0.1:8000`; public Kong origin)
  - `NEXT_PUBLIC_SUPABASE_URL` (default `http://127.0.0.1:54321`; Supabase Auth origin)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (required publishable anon key)
  - `NEXT_PUBLIC_STORAGE_ORIGIN` (default `http://127.0.0.1:9000`; MinIO or Azure Blob origin for CSP `connect-src`/`frame-src`/`img-src`)
  - `NEXT_PUBLIC_APP_ENV` (`local` | `staging` | `production`, default `local`)
  - `VERSION` (default `dev`, exposed as `NEXT_PUBLIC_APP_VERSION`)
- **Runtime `ENV`**:
  - Fixed in image: `NODE_ENV=production`, `NEXT_TELEMETRY_DISABLED=1`, `PORT=3000`, `HOSTNAME=0.0.0.0`.
  - Optional server-only runtime overrides (injected via Compose / Kubernetes ConfigMap, never baked in): `INTERNAL_API_URL` (e.g., `http://kong:8000` for Server Component / middleware fetches), `NEXT_ENABLE_API_REWRITE` (`"true"` | `"false"`).
  - Never accepts `DATABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_AUTH_HOOK_SECRET`, or `SMTP_PASS`.

## Test Notes
- **Build verification (`MNT2`)**:
  - `docker build -f frontend/Dockerfile --build-arg NEXT_PUBLIC_API_URL=http://127.0.0.1:8000 --build-arg NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=test-anon-key ./frontend` exits `0`.
- **Runtime & security verification**:
  - `docker run --rm --entrypoint id <image>` outputs `uid=10001(nustverse) gid=10001(nustverse)`.
  - Run container with `-p 127.0.0.1:3000:3000 -e INTERNAL_API_URL=http://host.docker.internal:8000` and verify `http://127.0.0.1:3000/` returns `200` (or `307` to `/login`) and `_next/static/*` assets return `200`.
  - Verify `.env*`, `src/`, `vitest`, `DATABASE_URL`, and `SUPABASE_JWT_SECRET` are absent from the final `runtime` image.
