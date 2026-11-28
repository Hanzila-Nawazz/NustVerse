# `frontend/src/app/api/v1/admin/resources/[id]/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/admin, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### DELETE /api/v1/admin/resources/{id} (removeResource)
- Export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `removeResource`, guard `Admin`, schema `removeResourceSchema`.
- Input: `ReasonRequest`. Output: `204`. SRS: ADM3 MOD5 ADM4.
- Domain call: `operations.removeResource(ctx,input)` from `@/lib/domain/admin`.
- Logic: Lock resource in hidden/archived state, reject otherwise. Delete every revision object idempotently before metadata removal, abort transaction on storage error for retry; current and old files never have active upload URLs. Clear resources.current_revision_id and file duplicate pointers/claims as constraints require, delete catalogue links via ON DELETE SET NULL, cascade relational children; append audit_log tombstone in same DB transaction. event_outbox and audit remain, no invented deleted state. No extra purge service required.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
