# `frontend/src/app/api/v1/auth/verify/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/auth, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### POST /api/v1/auth/verify (verifyEmail)
- Export async function POST(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `verifyEmail`, guard `Public`, schema `verifyEmailSchema`.
- Input: `{token_hash,type}` with `invite`, `magiclink` or `email_change`; for `signup` and `recovery` require `password` as well. Output: `200 SessionTokens` for signup, invite, magiclink and completed recovery, or `200 {email_change_pending:boolean}` for email change. SRS: AUTH3-4.
- Domain call: `operations.verifyEmail(ctx,input)` from `@/lib/domain/auth`.
- Logic: verify the Supabase proof. Signup checks the app expiry before verification. Signup and recovery set the password using the proof-issued session before returning it. If Auth refuses the password, return the session with `password_refused` so the client can send another one to PATCH /auth/password; the link itself is already used. Email change reports whether the second inbox still needs to confirm. Invite and magiclink issuance have no API endpoint. The email link points to the client callback.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
