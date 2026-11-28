# `frontend/package.json`

## API-only package manifest
The directory name frontend is retained for compatibility; this is the sole HTTP backend.
React/react-dom remain Next framework peer dependencies, not UI code. No Tailwind/components/client hooks,
React Query, icon/form libraries, SSR browser session adapter or ORM. pg preserves SQL migration ownership.
Pinned package versions were checked using npm registry metadata only on28 November 2026, including
Next/ESLint and Zod/OpenAPI peer ranges. Generate and commit package-lock.json at implementation;
no lockfile, dependencies or executable manifest is created in this docs-only phase. Transitive/security
and build compatibility remain implementation checks, not inferred from metadata.

```json
{
  "name": "nustverse-api",
  "version": "0.1.0",
  "private": true,
  "engines": {
    "node": ">=22.12.0 <25",
    "npm": ">=10"
  },
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint . --max-warnings=0",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:coverage": "vitest run --coverage",
    "test:integration": "bash ../scripts/test-api-core.sh",
    "test:smoke": "node tests/smoke.mjs"
  },
  "dependencies": {
    "next": "15.5.29",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "server-only": "0.0.1",
    "@supabase/supabase-js": "2.119.2",
    "zod": "4.6.7",
    "pg": "8.23.1",
    "jose": "6.2.18",
    "nats": "2.29.3",
    "minio": "8.0.7",
    "ioredis": "6.1.0",
    "@asteasolutions/zod-to-openapi": "9.1.0",
    "swagger-ui-dist": "5.36.0",
    "standardwebhooks": "1.3.0"
  },
  "devDependencies": {
    "typescript": "5.9.3",
    "eslint": "9.39.5",
    "eslint-config-next": "15.5.29",
    "@eslint/eslintrc": "3.3.7",
    "vitest": "5.1.2",
    "@vitest/coverage-v8": "5.1.2",
    "@types/node": "22.20.7",
    "@types/pg": "8.23.1",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0"
  },
  "type": "module",
  "overrides": {
    "postcss": "8.5.34",
    "decode-uri-component": "0.5.1"
  }
}
```

## Build and test acceptance
npm ci then lint/typecheck/test:coverage/build, one heavy job at a time. eslint CLI (not next lint).
Node22.12+ supports current Vitest/Vite; Next15 keeps src/middleware.ts contract. Pin runtime image to
compatible Node22 patch. Build emits standalone server and every endpoint without UI pages/layouts.
No build-time DB/Auth/object-store/network call, remote fonts or real env secret required. No dynamic
version ranges. Runtime secrets only from env, documented in infra/.env.example.md.

## API core implementation correction
Node 22.12+ and 24 are supported; local verification uses 24.22.3. The exact pinned dependencies remain,
with compatible patched PostCSS 8.5.34 and decode-uri-component 0.5.1 overrides. Generated lock data is real.
See README.md for the two remaining moderate MinIO transitive advisories and release boundaries.

Developer handoff: add pinned dev-only @apidevtools/swagger-parser and yaml for offline OpenAPI 3.1
validation and YAML generation. docs:generate runs the handoff test with WRITE_API_DOCS=1;
docs:validate runs its read-only parity/validation check. Minimum Node is22.19 for the parser dependency;
Node24.22.3 remains the verified build runtime. No runtime environment keys or credentials are added.
