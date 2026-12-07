# `frontend/src/app/api/v1/resources/drafts/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/resources/drafts (createDraft)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `createDraft`, guard `Student`, schema `createDraftSchema`.
- Input: `CreateDraftInput`. Output: `201 ContributionDetail`. SRS: UPL1 UPL5-6.
- Domain call: `operations.createDraft(ctx,input)` from `@/lib/domain/resources`.
- Logic: Insert public.resources as draft plus resource_tags atomically; incomplete fields permitted, present title <=120 and at most 5 distinct active tags.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
