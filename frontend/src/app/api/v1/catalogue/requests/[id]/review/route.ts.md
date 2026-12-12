# `frontend/src/app/api/v1/catalogue/requests/[id]/review/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/catalogue, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/catalogue/requests/{id}/review (reviewCatalogueRequest)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `reviewCatalogueRequest`, guard `Reviewer`, schema `reviewCatalogueRequestSchema`.
- Input: `ReviewCatalogueRequestInput`. Output: `200 CatalogueRequest`. SRS: CAT5 ADM2 ADM4.
- Domain call: `operations.reviewCatalogueRequest(ctx,input)` from `@/lib/domain/catalogue`.
- Logic: Call app_private.review_catalogue_request(actor,request_uuid,decision,reason,resolved_id). A scoped moderator moves pending_moderator to pending_admin/rejected; an administrator may set approved/rejected at either stage. Approval takes either resolved_id or new_entry; new_entry adds the course, instructor, term or type in the same transaction, linked to the request's programme or its school. Rejection reason required. Validate resolved row type and active hierarchy; do not silently apply offering to student draft.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
