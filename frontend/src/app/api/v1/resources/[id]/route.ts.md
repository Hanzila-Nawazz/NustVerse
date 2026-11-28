# `frontend/src/app/api/v1/resources/[id]/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/resources/{id} (getResource)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `getResource`, guard `Student`, schema `getResourceSchema`.
- Input: `path id:uuid`. Output: `200 ResourceDetail`. SRS: RES1-3 CHK7.
- Domain call: `operations.getResource(ctx,input)` from `@/lib/domain/resources`.
- Logic: Only published public.resources current checked revision; metadata/counts, caller flags, privacy-safe uploader. Files no object_key/storage_container or presigned URLs; hidden/nonexistent 404.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
