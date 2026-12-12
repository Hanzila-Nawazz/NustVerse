# `frontend/src/app/api/v1/auth/register/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/auth, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/auth/register (register)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `register`, guard `Public`, schema `registerSchema`.
- Input: `{email}`. Output: `202 {verification_required:true,email}`. SRS: AUTH1-5.
- Domain call: `operations.register(ctx,input)` from `@/lib/domain/auth`.
- Logic: Validate allowed domain using app_private.is_allowed_registration_email; call Supabase Auth signUp with a random password that is never shown, confirmation required. The student chooses the password in `verifyEmail`. Use the student address from `canonicalEmail`. Generic response prevents enumeration; an existing account gets a deferred password reset email instead of a change. Auth owns email delivery and default Student role is assigned when profile is created.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
