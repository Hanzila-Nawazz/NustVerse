# `frontend/src/app/api/v1/auth/hooks/before-user-created/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/auth, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/auth/hooks/before-user-created (beforeUserCreated)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `beforeUserCreated`, guard `Hook`, schema `beforeUserCreatedSchema`.
- Input: `Supabase {user:{id,email},metadata?:object}`. Output: `200 {} or HookError`. SRS: AUTH1 SEC6-8.
- Domain call: `operations.beforeUserCreated(ctx,input)` from `@/lib/domain/auth`.
- Logic: Verify Standard Webhooks signature over raw body using SUPABASE_AUTH_HOOK_SECRET and webhook-id/timestamp/signature headers, timestamp tolerance 5m; allow extra Auth payload keys; fail closed on domain lookup error. No user JWT. Private Supabase-to-Next network only, blocked at public Kong.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.

Live GoTrue correction: a signature-validated domain policy denial returns HTTP200 with HookError.error.
http_code403; GoTrue converts it to a rejected signup. Transport403 produced unexpected_failure500.
Signature/configuration failures retain their non-2xx status. OpenAPI200 documents both {} and HookError.
