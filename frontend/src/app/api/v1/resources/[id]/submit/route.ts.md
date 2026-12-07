# `frontend/src/app/api/v1/resources/[id]/submit/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/resources/{id}/submit (submitResource)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `submitResource`, guard `Owner`, schema `submitResourceSchema`.
- Input: `SubmitInput; optional Idempotency-Key must equal idempotency_key`. Output: `202 SubmitResult`. SRS: UPL1-8 CHK1-7.
- Domain call: `operations.submitResource(ctx,input)` from `@/lib/domain/resources`.
- Logic: Validate resolved required choices and active offering hierarchy; call app_private.submit_resource(actor_id,resource_uuid,request_key,revision_uuid). Same key/resource/revision returns original; conflict 409. Helper atomically sets processing, charges only first submit and creates job/outbox. Return accepted even if broker unavailable.
- Go job: file-check-worker via resource.check_requested; notification-worker via resource.status_changed. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
