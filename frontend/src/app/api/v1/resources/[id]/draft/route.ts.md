# `frontend/src/app/api/v1/resources/[id]/draft/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### PATCH /api/v1/resources/{id}/draft (updateDraft)
- Export async function PATCH(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `updateDraft`, guard `Owner`, schema `updateDraftSchema`.
- Input: `UpdateDraftInput`. Output: `200 ContributionDetail`. SRS: UPL5-6.
- Domain call: `operations.updateDraft(ctx,input)` from `@/lib/domain/resources`.
- Logic: Lock public.resources; only draft/changes_requested; merge optional fields, validate active offering and type, replace tags transactionally. No client status/current_revision_id writes.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

### DELETE /api/v1/resources/{id}/draft (deleteDraft)
- Export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `deleteDraft`, guard `Owner`, schema `deleteDraftSchema`.
- Input: `path id:uuid`. Output: `204`. SRS: UPL5.
- Domain call: `operations.deleteDraft(ctx,input)` from `@/lib/domain/resources`.
- Logic: Lock draft only; reject submitted revisions. Delete private objects idempotently before deleting metadata; refuse while an unexpired upload session could still PUT; failed storage delete leaves metadata for retry. No arbitrary storage keys accepted.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
