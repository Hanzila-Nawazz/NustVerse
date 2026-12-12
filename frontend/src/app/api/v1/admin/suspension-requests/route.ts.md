# `frontend/src/app/api/v1/admin/suspension-requests/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/accounts, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/admin/suspension-requests (listSuspensionRequests)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `listSuspensionRequests`, guard `Admin`, schema `listSuspensionRequestsSchema`.
- Input: `AdminSupportRequestQuery`. Output: `200 ListResponse<SupportRequestAdminView>`. SRS: PROF5 ADM2.
- Domain call: `operations.listSuspensionRequests(ctx,input)` from `@/lib/domain/accounts`.
- Logic: Read public.support_requests with private requester name/email available to admin only.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.

## School lock extension - 29 November 2026
The category query accepts school_change. The private administrator response includes requested_school_id alongside existing requester identity and decision fields.
