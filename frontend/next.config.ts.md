# `frontend/next.config.ts`

## Export
Default NextConfig: output:"standalone", poweredByHeader:false, compress:true, reactStrictMode:true,
serverExternalPackages:["pg","nats","minio","ioredis","swagger-ui-dist"].
outputFileTracingIncludes for /api/v1/docs includes swagger-ui-dist JS/CSS files read by OpenAPI helper.
No rewrites to Go/Kong, public env injection, image configuration, remote fonts or UI build requirements.
No root layout/page is needed for route-handler-only App Router. Runtime dependencies connect lazily.
Build must succeed with no DB/Auth/Redis/NATS/MinIO service available. Health path /api/v1/healthz.
Tests: inspect standalone artifact and offline build, route manifest matches ENDPOINTS, no UI routes.

## API core phase clarification
Set explicit outputFileTracingRoot to frontend so the parent tooling lockfile cannot nest the standalone server under frontend/. Build worker count is one for laptop memory. The framework-generated 404 artifact is expected; no application UI source is added.

Standalone verification found the pinned sender appends Content-Type as an array, which native Next
compression rejects. headers() sets application/json for /api/v1 paths except docs before the sender runs,
so native compression receives a string. This is response configuration and does not alter input Content-Type.
Swagger keeps its handler text/html type. No handler gzips bytes or sets encoding headers that Next strips.
The standalone smoke test proves gzip and explicit gzip;q=0 handling on the wire.

Developer handoff: rewrite /api/docs internally to /api/v1/docs. It serves identical offline HTML/CSP,
without a redirect or UI page. Middleware includes and normalizes this alias for method/CORS policy.
