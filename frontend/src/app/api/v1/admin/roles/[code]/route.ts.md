# `frontend/src/app/api/v1/admin/roles/[code]/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/admin and the strict schema from @/lib/validation.
No JSX, ORM, Edge DB access or module-scope network calls.

## Exports and contracts

### PATCH /api/v1/admin/roles/{code} (updateRole)
- apiRoute operationId `updateRole`, guard `Admin`, schema `updateRoleSchema`.
- Input: `UpdateRoleInput`. Output: `200 RoleSummary`. SRS: AUTH5 ADM2 ADM4.
- Domain call: `operations.updateRole(ctx,input)` from `@/lib/domain/admin`.
- Logic: Changes name, description and/or the full permission set; the code never changes. System roles return 409 role_locked. Holders are invalidated in the actor cache after commit. Audited.
- Go job: none.

### DELETE /api/v1/admin/roles/{code} (deleteRole)
- apiRoute operationId `deleteRole`, guard `Admin`, schema `deleteRoleSchema`.
- Input: `{reason}`. Output: `204`. SRS: AUTH5 ADM2 ADM4.
- Domain call: `operations.deleteRole(ctx,input)` from `@/lib/domain/admin`.
- Logic: Custom roles only (system roles 409 role_locked). Returns 409 role_in_use while any user holds the role; permission rows cascade. Audited.
- Go job: none.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb; tests/custom-roles.test.ts covers the role
operations and the central custom-role permission check.
