# `frontend/src/middleware.ts`

## Exports and boundary
Import NextRequest/NextResponse only. Export function middleware(request:NextRequest):NextResponse,
config={matcher:["/api/v1/:path*"]}. Canonical single middleware file, no root middleware.ts duplicate.
Propagate sanitized request ID, security headers and allowlisted CORS preflight; do not import pg, NATS,
MinIO or Node-only auth libraries into Edge middleware. Route-level lib/http authenticates/authorizes every
operation and enforces fresh DB status. No page redirects, cookies, auth refresh, API rewrites or UI paths.
For unknown /api/v1 paths return standardized JSON404 using a generated lightweight endpoint manifest;
method fallback405/Allow includes HEAD prevention. Exact static routes outrank dynamic UUID routes.
Do not use middleware for secret or internal network trust alone. Tests: unknown route, preflight origin,
method parity, no redirects, only /api/v1 matching, no Node server modules in middleware bundle.

Developer handoff: include /api/docs in matcher and normalize it to /api/v1/docs before inventory and
allowed-method lookups. Apply the same CORS, method, request-ID and no-store policy before its rewrite.
