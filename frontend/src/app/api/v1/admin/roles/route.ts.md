# `frontend/src/app/api/v1/admin/roles/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import apiRoute from @/lib/http, operations from @/lib/domain/admin and the strict schema from @/lib/validation.
No JSX, ORM, Edge DB access or module-scope network calls.

## Exports and contracts

### GET /api/v1/admin/roles (listRoles)
- apiRoute operationId `listRoles`, guard `Admin`, schema `listRolesSchema`.
- Input: `none`. Output: `200 {items: RoleSummary[]}`. SRS: AUTH5 ADM2 ADM4.
- Domain call: `operations.listRoles(ctx,input)` from `@/lib/domain/admin`.
- Logic: System roles first, then custom roles by name, each with permission rows and user_count. Not paginated: the role list is small.
- Go job: none.

### POST /api/v1/admin/roles (createRole)
- apiRoute operationId `createRole`, guard `Admin`, schema `createRoleSchema`.
- Input: `CreateRoleInput`. Output: `201 RoleSummary`. SRS: AUTH5 ADM2 ADM4.
- Domain call: `operations.createRole(ctx,input)` from `@/lib/domain/admin`.
- Logic: Code is the slug of name (lowercase, hyphens, max 40, prefixed role- when it starts with a digit). A taken code returns 409 conflict. Only permission rows with at least one true flag are stored. Audited as entity_type role with details.role_code.
- Go job: none.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb; tests/custom-roles.test.ts covers the role
operations and the central custom-role permission check.
