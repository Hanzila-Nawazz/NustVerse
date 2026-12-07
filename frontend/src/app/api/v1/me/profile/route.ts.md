# `frontend/src/app/api/v1/me/profile/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/profiles, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/me/profile (getMyProfile)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `getMyProfile`, guard `Token`, schema `getMyProfileSchema`.
- Input: `none`. Output: `200 MyProfile`. SRS: PROF1-6 AUTH5.
- Domain call: `operations.getMyProfile(ctx,input)` from `@/lib/domain/profiles`.
- Logic: Read own auth.users email/confirmation and public.profiles, user_roles, moderator_scopes; absence of profile returns onboarding state, never creates a row on GET.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

### PUT /api/v1/me/profile (upsertMyProfile)
- Export async function PUT(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `upsertMyProfile`, guard `Verified`, schema `upsertMyProfileSchema`.
- Input: `UpsertProfileInput`. Output: `200 MyProfile`. SRS: PROF1-6 AUTH5.
- Domain call: `operations.upsertMyProfile(ctx,input)` from `@/lib/domain/profiles`.
- Logic: Upsert own public.profiles after hierarchy/active programme validation. Programme and admission_year required at initial completion. Do not accept roles, suspensions or batch_self_changes. Existing admission_year changes use change_own_batch, never overwrite through upsert.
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
GET also returns locked_school_id and approved_school_ids for the verified domain. PUT derives campus/school from programme_id and rejects a different locked school with 422 school_locked_to_email_domain unless an exact approved override exists. NULL domain school_id is unrestricted. No new route or env key.
