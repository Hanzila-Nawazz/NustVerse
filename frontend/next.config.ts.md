# `frontend/next.config.ts`

## Export
Default NextConfig: output:"standalone", poweredByHeader:false, compress:true, reactStrictMode:true,
serverExternalPackages:["pg","nats","minio","ioredis","swagger-ui-dist"].
outputFileTracingIncludes for /api/v1/docs includes swagger-ui-dist JS/CSS files read by OpenAPI helper.
No rewrites to Go/Kong, public env injection, image configuration, remote fonts or UI build requirements.
No root layout/page is needed for route-handler-only App Router. Runtime dependencies connect lazily.
Build must succeed with no DB/Auth/Redis/NATS/MinIO service available. Health path /api/v1/healthz.
Tests: inspect standalone artifact and offline build, route manifest matches ENDPOINTS, no UI routes.
