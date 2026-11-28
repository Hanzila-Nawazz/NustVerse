# `frontend/src/lib/http.ts`

## Exports and dependencies
Import NextRequest, auth, validation, errors, redis, config and node:crypto.
Export type RouteContext={params:Promise<Record<string,string>>}, type RequestContext={requestId:string;
actor?:Actor;signal:AbortSignal;deps:Dependencies}; apiRoute(operationId,guard,schema,operation):RouteHandler;
jsonResponse(value,status,requestId):Response; methodNotAllowed(allowed:string[]):Response.
Pipeline: request ID sanitized/generated, allowlisted CORS/preflight, strict request size (stream cap even
without Content-Length), content type, deadline, public/internal/hook access rule, auth/rate checks, params
await+Zod input, operation, JSON/no-content or documented HTML/spec response, safe errors/access log finally.
Hook reads raw signed body before JSON; hook responses use HookError provider envelope including failures.
No log bodies/auth headers/URLs with query tokens. Log operationId/method/path template/status/duration/id.
CORS origin exact allowlist, Vary:Origin, no credentials; methods match endpoint, unknown methods standardized
405/Allow. Global middleware supplies request ID/CORS/unknown-path errors without duplicating domain auth.
No-store for authenticated/auth operations, nosniff, safe content dispositions, generic internal errors.
Next compress:true compresses JSON >1KB on production server (PER4); confirm gzip in deployed-local test.
Add explicit HEAD handling returning 405 where framework would otherwise synthesize GET behavior, so
OpenAPI inventory represents public methods. Timeout releases DB/storage handles through finally/abort.
Tests: chunked oversized payload, errors, CORS, 405, unknown path404, no-store, abort, masked logs, gzip.
