# `frontend/src/app/api/v1/moderation/flagged-accounts/[id]/suspension-requests/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/accounts, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/moderation/flagged-accounts/{id}/suspension-requests (requestSuspension)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `requestSuspension`, guard `Reviewer`, schema `requestSuspensionSchema`.
- Input: `ReviewSupportRequestInput`. Output: `200 SupportRequest`. SRS: PROF5 ADM2 ADM4.
- Domain call: `operations.requestSuspension(ctx,input)` from `@/lib/domain/accounts`.
- Logic: app_private.review_support_request(actor,request_uuid,approve,reason); approved batch correction updates profile without consuming self-change; all decisions need reason; already reviewed 409; invalidate affected profile cache.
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
Approving school_change atomically creates an immutable verified-domain/school override and support audit; rejection creates no grant. The student next chooses a programme in that school via PUT /me/profile. Reason is required. Changed requester domain returns 409 school_change_domain_changed; repeated review returns 409 invalid_state.
