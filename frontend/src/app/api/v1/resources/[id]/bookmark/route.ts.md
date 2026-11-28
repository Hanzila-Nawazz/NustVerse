# `frontend/src/app/api/v1/resources/[id]/bookmark/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/interactions, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### PUT /api/v1/resources/{id}/bookmark (addBookmark)
- Export async function PUT(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `addBookmark`, guard `Student`, schema `addBookmarkSchema`.
- Input: `path id:uuid`. Output: `200 BookmarkStatusResponse`. SRS: RES4.
- Domain call: `operations.addBookmark(ctx,input)` from `@/lib/domain/interactions`.
- Logic: Use public.bookmarks primary key(user_id,resource_id), parameterized insert ON CONFLICT DO NOTHING or own-row delete; serialize on resource. Repeated requests idempotent; inserts require published. Deletion may remove own row after hiding; never leak hidden details.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

### DELETE /api/v1/resources/{id}/bookmark (removeBookmark)
- Export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `removeBookmark`, guard `Student`, schema `removeBookmarkSchema`.
- Input: `path id:uuid`. Output: `200 BookmarkStatusResponse`. SRS: RES4.
- Domain call: `operations.removeBookmark(ctx,input)` from `@/lib/domain/interactions`.
- Logic: Use public.bookmarks primary key(user_id,resource_id), parameterized insert ON CONFLICT DO NOTHING or own-row delete; serialize on resource. Repeated requests idempotent; inserts require published. Deletion may remove own row after hiding; never leak hidden details.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
