# `frontend/src/app/api/v1/moderation/reports/[resourceId]/dismiss/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/moderation, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/moderation/reports/{resourceId}/dismiss (dismissReports)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `dismissReports`, guard `Reviewer`, schema `dismissReportsSchema`.
- Input: `path resourceId:uuid; {reason: 3..500 chars}`. Output: `200 {resource_id:uuid,dismissed_count:int}`. SRS: MOD5 MOD6.
- Domain call: `operations.dismissReports(ctx,input)` from `@/lib/domain/moderation`.
- Logic: same scope as listReports (administrator, or can_moderate_course; out of scope is 404). Own upload is 403 forbidden. The resource must be published or hidden, otherwise 409 invalid_state. Marks every open report resolved with resolved_by and the reason, and writes a `reports_dismissed` audit entry. No open reports is 409 invalid_state. The resource status does not change.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
