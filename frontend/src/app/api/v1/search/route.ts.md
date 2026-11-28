# `frontend/src/app/api/v1/search/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/search, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/search (search)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `search`, guard `Student`, schema `searchSchema`.
- Input: `SearchQueryParams`. Output: `200 ListResponse<SearchResultItem>`. SRS: SRCH1-9 PER1 PER4.
- Domain call: `operations.search(ctx,input)` from `@/lib/domain/search`.
- Logic: app_private.search_resources for nonempty q, hydrate ordered cards; empty q uses parameterized published-only query with same combined filters and relevance boosts. 20/page fixed, q<=200, page<=500. Optional no-result logging never stores actor/IP. Do not claim has_more from len==20: run next-page existence query in same read snapshot.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
