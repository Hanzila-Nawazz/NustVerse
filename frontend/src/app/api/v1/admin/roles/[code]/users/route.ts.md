# `frontend/src/app/api/v1/admin/roles/[code]/users/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/admin and the strict schema from @/lib/validation.
No JSX, ORM, Edge DB access or module-scope network calls.

## Exports and contracts

### GET /api/v1/admin/roles/{code}/users (roleUsers)
- apiRoute operationId `roleUsers`, guard `Admin`, schema `roleUsersSchema`.
- Input: `path code; Page`. Output: `200 ListResponse<AdminUserSummary>`. SRS: AUTH5 ADM2 ADM4.
- Domain call: `operations.roleUsers(ctx,input)` from `@/lib/domain/admin`.
- Logic: Users holding the role, ordered by display name. Unknown code returns 404.
- Go job: none.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb; tests/custom-roles.test.ts covers the role
operations and the central custom-role permission check.
