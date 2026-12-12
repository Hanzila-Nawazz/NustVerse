# `frontend/src/app/api/v1/admin/users/[id]/roles/[role]/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/admin, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### DELETE /api/v1/admin/users/{id}/roles/{role} (revokeRole)
- Export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `revokeRole`, guard `Admin`, schema `revokeRoleSchema`.
- Input: `ReasonRequest; role:moderator or administrator`. Output: `204`. SRS: AUTH5 ADM2 ADM4.
- Domain call: `operations.revokeRole(ctx,input)` from `@/lib/domain/admin`.
- Logic: Delete public.user_roles target role (any code except student, custom roles included; only system administrators), moderator_scopes cascade; retain student role and at least one active administrator via serialized advisory lock; audit/invalidate actor cache.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
