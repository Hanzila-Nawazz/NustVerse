# `frontend/src/app/api/v1/auth/password-reset/route.ts`

Export Node.js, force-dynamic route `POST` with revalidate 0. Use
`apiRoute('requestPasswordReset', 'Public', requestPasswordResetSchema, operations.requestPasswordReset)`.
Return 405 with Allow for unsupported methods and let middleware handle CORS.

- Send `{email}`. The response is `202 {accepted:true,email}`.
- Schedule the fixed-redirect Supabase recovery email after responding, to the typed address. If that address has no sign-in but the student has an account, send a signup link to it instead. Preserve a uniform response for known and unknown addresses and provider throttling. Use the shared rate.auth bucket.
- Test route registration, strict input, status, guard and forbidden methods.
