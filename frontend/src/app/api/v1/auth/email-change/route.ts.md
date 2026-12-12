# `frontend/src/app/api/v1/auth/email-change/route.ts`

Export Node.js, force-dynamic route `POST` with revalidate 0. Use
`apiRoute('requestEmailChange', 'Verified', requestEmailChangeSchema, operations.requestEmailChange)`.
Return 405 with Allow for unsupported methods and let middleware handle CORS.

- Send `{email}`. The response is `202 {verification_required:true}`.
- Preflight the active allowed domain and current school or target-domain override before asking Supabase to send both confirmations. The SQL trigger revalidates policy when the pending address is written and when it is adopted. Rate-limit by actor and auth IP.
- Send nothing when the address already opens this account. Refuse with 409 `main_address_required` when the session belongs to the student's other address. Apply the student school lock to a new student address.
- Test route registration, strict input, status, guard and forbidden methods.
