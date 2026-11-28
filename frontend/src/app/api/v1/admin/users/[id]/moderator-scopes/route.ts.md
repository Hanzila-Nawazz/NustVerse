# `frontend/src/app/api/v1/admin/users/[id]/moderator-scopes/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/admin, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### PUT /api/v1/admin/users/{id}/moderator-scopes (replaceScopes)
- Export async function PUT(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `replaceScopes`, guard `Admin`, schema `replaceScopesSchema`.
- Input: `ReplaceModeratorScopesRequest`. Output: `200 AdminUserSummary`. SRS: MOD1 ADM2 ADM4.
- Domain call: `operations.replaceScopes(ctx,input)` from `@/lib/domain/admin`.
- Logic: Replace public.moderator_scopes atomically with programme_id/admission_year, user must hold moderator role, assigned_by actor. Programme membership scopes papers; batch recorded, no offering batch filter.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
