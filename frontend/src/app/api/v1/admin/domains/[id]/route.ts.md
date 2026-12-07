# `frontend/src/app/api/v1/admin/domains/[id]/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/admin, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### PATCH /api/v1/admin/domains/{id} (updateAdminAllowedDomain)
- Export async function PATCH(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `updateAdminAllowedDomain`, guard `Admin`, schema `updateAdminAllowedDomainSchema`.
- Input: `UpdateAllowedDomainInput`. Output: `200 AllowedEmailDomain`. SRS: AUTH1 ADM1 ADM4.
- Domain call: `operations.updateAdminAllowedDomain(ctx,input)` from `@/lib/domain/admin`.
- Logic: Write public.allowed_email_domains with strict allowed fields, required reason and audit_log in one transaction. Respect generated normalized_code and foreign keys; deactivate used rows. School/campus identity from parent, no arbitrary table identifiers. Domain changes apply immediately to registration checks.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
