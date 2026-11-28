# `frontend/src/app/api/v1/admin/users/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/admin, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/admin/users (adminUsers)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `adminUsers`, guard `Admin`, schema `adminUsersSchema`.
- Input: `AdminUserQuery`. Output: `200 ListResponse<AdminUserSummary>`. SRS: ADM2 SEC7.
- Domain call: `operations.adminUsers(ctx,input)` from `@/lib/domain/admin`.
- Logic: Paginated public.profiles/user_roles and authorized auth.users projection; emails admin only; no tokens or password hashes.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
