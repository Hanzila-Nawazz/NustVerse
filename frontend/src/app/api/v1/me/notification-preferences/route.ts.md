# `frontend/src/app/api/v1/me/notification-preferences/route.ts`

## Runtime and imports
Node.js route handlers only. Export runtime = "nodejs", dynamic = "force-dynamic" and revalidate = 0.
Import NextRequest from next/server, apiRoute from @/lib/http, operations from
@/lib/domain/notifications, and its strict schema/DTOs from @/lib/validation and @/lib/contracts.
Route context is {params:Promise<Record<string,string>>}; await params before validating UUIDs.
No JSX, React rendering, ORM, Edge DB access, file payload buffering or module-scope network calls.

## Exports and contracts

### GET /api/v1/me/notification-preferences (getPreferences)
- Export async function GET(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `getPreferences`, guard `Student`, schema `getPreferencesSchema`.
- Input: `none`. Output: `200 NotificationPreferences`. SRS: NOTF6.
- Domain call: `operations.getPreferences(ctx,input)` from `@/lib/domain/notifications`.
- Logic: Read public.notification_preferences, default email_enabled true without mutating GET. email_to is the address in use; addresses lists every NUST address of the student.
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

### PUT /api/v1/me/notification-preferences (putPreferences)
- Export async function PUT(request: NextRequest, context: RouteContext): Promise<Response>.
- apiRoute operationId `putPreferences`, guard `Student`, schema `putPreferencesSchema`.
- Input: `UpdatePreferencesInput`. Output: `200 NotificationPreferences`. SRS: NOTF6.
- Domain call: `operations.putPreferences(ctx,input)` from `@/lib/domain/notifications`.
- Logic: Upsert own email_enabled and, when sent, email_to, which must be a verified address of the student (422 otherwise).
- Go job: none. Register this verb/path/request/response/errors in OpenAPI registry.

## Error, environment and test contract
Use ENDPOINTS.md shared errors/limits and lib/http standardized translation; never leak internals.
No new env keys in route modules; dependencies come from lib/config and domain modules.
Handle OPTIONS centrally; unsupported methods return 405 with Allow and JSON envelope.
Tests in tests/routes.test.ts exercise every exported verb, happy response status/schema, malformed
input, wrong role, cross-owner/scope/lineage denial, dependency failure, no-store and secret redaction.
Public handlers verify no actor required; protected handlers reject missing/expired JWT and suspended actors
except Appeal/Token allowances. Hook tests verify raw-body signatures/replay age and fail-closed domain checks.
