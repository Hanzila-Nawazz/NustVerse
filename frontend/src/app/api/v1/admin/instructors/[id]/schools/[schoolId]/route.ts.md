# `frontend/src/app/api/v1/admin/instructors/[id]/schools/[schoolId]/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/admin, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### DELETE /api/v1/admin/instructors/{id}/schools/{schoolId} (unlinkInstructorsSchools)
- Export async function DELETE(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `unlinkInstructorsSchools`, guard `Admin`, schema `unlinkInstructorsSchoolsSchema`.
- Input: `ReasonRequest`. Output: `204`. SRS: CAT2-3 CAT6 ADM1 ADM4.
- Domain call: `operations.unlinkInstructorsSchools(ctx,input)` from `@/lib/domain/admin`.
- Logic: Parameterized delete public.instructor_schools with actor/reason audit, verify parent-child identity. Alias SQL triggers refresh search; links change moderator scope immediately. Repeated linking can return existing row, never duplicate audits.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
