# `frontend/src/app/api/v1/catalogue/requests/queue/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/catalogue, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/catalogue/requests/queue (catalogueQueue)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `catalogueQueue`, guard `Reviewer`, schema `catalogueQueueSchema`.
- Input: `CatalogueRequestQueueQuery`. Output: `200 ListResponse<CatalogueRequest>`. SRS: CAT5 MOD1 ADM2.
- Domain call: `operations.catalogueQueue(ctx,input)` from `@/lib/domain/catalogue`.
- Logic: Moderators see pending_moderator requests in their programme scopes. Administrators see every open request, so a programme without a moderator does not block one.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
