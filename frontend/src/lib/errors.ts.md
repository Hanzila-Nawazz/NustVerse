# `frontend/src/lib/errors.ts`

## Exports
Export class AppError extends Error {status:number;code:string;details?:Record<string,string>},
toAppError(error:unknown,operationId:string):AppError, errorResponse(error,requestId):Response.
Use ErrorResponse from contracts and ENDPOINTS statuses. Map SQLSTATE 23505=>409, 23514=>422,
42501=>403, P0002=>404; helper P0001 maps operation-specific business conditions using an explicit safe map.
Never send exception.message blindly. Connection/timeouts 503, unknown 500. Auth failures generic 401.
Every response has request_id, no raw SQL/detail/token/password/email/storage URL. JSON parse 400,
unknown field/type 422, path/query parse 400, size 413, content type 415, unsupported method 405.
Tests cover each code, validation details (field paths only, no submitted values), redaction and cause logs.

## School lock errors
Map SQLSTATE 23514 with constraint profiles_email_domain_school_lock to 422 school_locked_to_email_domain and safe next_action instructions. Other check constraints retain generic validation_error. reviewSupport maps the exact stale-domain helper message to 409 school_change_domain_changed. Never return raw database messages.

`schoolLocked()` builds the 422 school_locked_to_email_domain error for the SQL constraint and `student-email.ts`.
