# `frontend/src/app/api/v1/moderation/queue/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/moderation, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/moderation/queue (moderationQueue)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `moderationQueue`, guard `Reviewer`, schema `moderationQueueSchema`.
- Input: `Page; course_id?:uuid`. Output: `200 ListResponse<ModerationQueueItem>`. SRS: MOD1-2 MOD7.
- Domain call: `operations.moderationQueue(ctx,input)` from `@/lib/domain/moderation`.
- Logic: public.moderation_queue scoped by can_moderate_course or administrator; oldest pending_since/resource_id first. Own uploads are listed with is_own_upload true; review_resource refuses to publish them for their uploader, escalation_at exposed; escalated review admin only.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
