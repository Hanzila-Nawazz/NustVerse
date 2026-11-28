# `frontend/src/app/api/v1/resources/[id]/revisions/[revisionId]/upload-urls/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/resources, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/resources/{id}/revisions/{revisionId}/upload-urls (uploadURL)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `uploadURL`, guard `Owner`, schema `uploadURLSchema`.
- Input: `CreateUploadSessionInput`. Output: `201 UploadSessionResponse`. SRS: UPL2 UPL4.
- Domain call: `operations.uploadURL(ctx,input)` from `@/lib/domain/resources`.
- Logic: Lock resource and unsubmitted owned files revision; enforce slot 1..5 and byte_size 1..26214400; create public.resource_files quarantine and upload_sessions. Random server object_key per session, exact length signed, <=10m TTL. Submitted revision immutable. No file payload through Next.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
