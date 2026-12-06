# `frontend/src/app/api/v1/auth/reauthenticate/route.ts`

Export Node.js, force-dynamic route `POST` with revalidate 0. Use
`apiRoute('requestReauthentication', 'Verified', requestReauthenticationSchema, operations.requestReauthentication)`.
Return 405 with Allow for unsupported methods and let middleware handle CORS.

- Send an empty request body. The response is `202 {verification_required:true}`.
- Send the Supabase reauthentication OTP to the current mailbox for password changes. Rate-limit by actor and auth IP.
- Test route registration, strict input, status, guard and forbidden methods.
