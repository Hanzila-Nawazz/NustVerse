# `frontend/src/app/api/v1/resources/[id]/metadata/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### PATCH /api/v1/resources/{id}/metadata (editMetadata)
- Export async function PATCH(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `editMetadata`, guard `Owner`, schema `editMetadataSchema`.
- Input: `EditMetadataInput`. Output: `200 ContributionDetail`. SRS: UPL7.
- Domain call: `operations.editMetadata(ctx,input)` from `@/lib/domain/resources`.
- Call app_private.edit_contribution(actor,resource_uuid,new_title,new_description,new_tags) to preserve the current revision and enforce helper states. Published title or description changes return the resource to processing. Tag-only changes preserve publication.
- Background job: content-check-worker via resource.content_check_requested on published text changes. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
