# `frontend/src/app/api/v1/courses/[id]/follow/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/notifications, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### PUT /api/v1/courses/{id}/follow (follow)
- Export async function PUT(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `follow`, guard `Student`, schema `followSchema`.
- Input: `path id:uuid`. Output: `200 {course_id:uuid,following:true}`. SRS: NOTF4.
- Domain call: `operations.follow(ctx,input)` from `@/lib/domain/notifications`.
- Logic: Insert public.course_follows idempotently for active course.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

### DELETE /api/v1/courses/{id}/follow (unfollow)
- Export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `unfollow`, guard `Student`, schema `unfollowSchema`.
- Input: `path id:uuid`. Output: `200 {course_id:uuid,following:false}`. SRS: NOTF4.
- Domain call: `operations.unfollow(ctx,input)` from `@/lib/domain/notifications`.
- Logic: Delete own public.course_follows idempotently.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
