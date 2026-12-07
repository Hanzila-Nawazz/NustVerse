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

## API core phase clarification
Dependencies are explicitly injectable, including stateless Auth transport and transaction boundary. Only documented operational health/spec/docs bypass service configuration. Public private-route guards default closed through API_PRIVATE_ROUTES_ENABLED; network isolation is a deployment requirement, never inferred from forwarded headers. TRUSTED_PROXY_SECRET authenticates the Kong-injected x-real-ip for rate buckets; absent/mismatched secret uses a conservative shared direct bucket. Request logs contain operation/path template/status/duration/id only. Abort is checked before transaction commit; external dependencies have their own bounded timeouts.

Static route params normalize undefined to {}, matching Next runtime behavior. Compression is handled by
Next with the JSON response-type configuration documented in next.config.ts.md; handlers always return
uncompressed Response bodies because the pinned sender strips Content-Encoding response headers.

RequestContext has optional accessToken:string for the logout operation only. It is request-local and never
logged or cached. OpenAPI 405 and 429 responses declare Allow and Retry-After headers through Zod schemas.

Fetch the cached settings snapshot before applying the public or authenticated role bucket. Search and signed file URLs have additional actor limits. Public Auth uses its IP bucket. Pagination defaults and maxima are applied after Zod validates the query shape.

Live GoTrue correction: a signature-validated domain policy denial returns HTTP200 with HookError.error.
http_code403; GoTrue converts it to a rejected signup. Transport403 produced unexpected_failure500.
Signature/configuration failures retain their non-2xx status. OpenAPI200 documents both {} and HookError.

Public resend and recovery deliveries use the injected Next after-response scheduler. Validate input and enforce the app settings rate bucket before scheduling.
