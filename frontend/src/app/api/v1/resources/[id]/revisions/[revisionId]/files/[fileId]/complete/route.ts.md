# `frontend/src/app/api/v1/resources/[id]/revisions/[revisionId]/files/[fileId]/complete/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/resources/{id}/revisions/{revisionId}/files/{fileId}/complete (completeUpload)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `completeUpload`, guard `Owner`, schema `completeUploadSchema`.
- Input: `{session_id:uuid}`. Output: `200 ResourceFileView`. SRS: UPL4 CHK7.
- Domain call: `operations.completeUpload(ctx,input)` from `@/lib/domain/resources`.
- Logic: Lock resource/file/session; validate ownership, lineage, issued URL expiry and unsubmitted revision. HEAD quarantine size equals byte_size; mark upload_completed_at/completed_at once. Require immutable pinned upload: wait until PUT URL expires before accepting completion, so replay cannot replace checked bytes. Expiry governs upload time; completion records the validated pre-expiry object LastModified, not late API wall clock. Before URL expiry return409 upload_not_finalized; after expiry accept only an object written inside that session window. Missing object or invalid LastModified rejects. Signing/completion tests must prove replay cannot race submission.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
