# `frontend/src/app/api/v1/moderation/resources/[id]/files/[fileId]/preview-url/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/moderation, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/moderation/resources/{id}/files/{fileId}/preview-url (moderationPreview)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `moderationPreview`, guard `Reviewer`, schema `moderationPreviewSchema`.
- Input: `path UUIDs`. Output: `201 {file_id:uuid,url:string,expires_at:timestamp}`. SRS: MOD3 RES2 CHK7.
- Domain call: `operations.moderationPreview(ctx,input)` from `@/lib/domain/moderation`.
- Logic: Scope plus non-self reviewer and current pending_review revision; admin required when escalated. Only passed clean PDF/images; <=5m inline URL. Do not insert resource_downloads because trigger allows published only. Audit preview access. No quarantine signing.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
