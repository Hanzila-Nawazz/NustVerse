# `frontend/src/app/api/v1/catalogue/requests/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/catalogue, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/catalogue/requests (createCatalogueRequest)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `createCatalogueRequest`, guard `Student`, schema `createCatalogueRequestSchema`.
- Input: `CreateCatalogueRequestInput`. Output: `201 CatalogueRequest`. SRS: CAT5 UPL6.
- Domain call: `operations.createCatalogueRequest(ctx,input)` from `@/lib/domain/catalogue`.
- Logic: For resource_id call app_private.request_contribution_option(actor,resource_uuid,option_kind,option_name,option_code), then persist optional details in same transaction; only owned draft/changes_requested. Without resource_id insert requester programme request. Kind course/instructor/term/resource_type, one open choice per draft/kind.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
