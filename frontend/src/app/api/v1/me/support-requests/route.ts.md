# `frontend/src/app/api/v1/me/support-requests/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/support, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/me/support-requests (createSupport)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `createSupport`, guard `Appeal`, schema `createSupportSchema`.
- Input: `CreateSupportRequestInput`. Output: `201 SupportRequest`. SRS: PROF5 ADM2.
- Domain call: `operations.createSupport(ctx,input)` from `@/lib/domain/support`.
- Logic: Insert public.support_requests for actor. category batch_correction requires requested_year and used self-correction; others forbid requested_year. One pending batch request enforced by unique index. Profile must exist; suspended users may appeal.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

### GET /api/v1/me/support-requests (listMySupport)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `listMySupport`, guard `Appeal`, schema `listMySupportSchema`.
- Input: `Page`. Output: `200 ListResponse<SupportRequest>`. SRS: PROF5 ADM2.
- Domain call: `operations.listMySupport(ctx,input)` from `@/lib/domain/support`.
- Logic: Own public.support_requests only, include review_reason, never another requester private text.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.

## School lock extension - 29 November 2026
POST also accepts school_change with requested_school_id and a typed nonblank reason, forbidding requested_year. Other categories forbid requested_school_id. GET/POST responses include requested_school_id for school requests. One pending school request per actor returns 409 on duplicates. Existing Appeal guard applies.
