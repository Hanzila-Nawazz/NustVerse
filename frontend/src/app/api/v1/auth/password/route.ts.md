# `frontend/src/app/api/v1/auth/password/route.ts`

Export Node.js, force-dynamic route `PATCH` with revalidate 0. Use
`apiRoute('changePassword', 'Verified', changePasswordSchema, operations.changePassword)`.
Return 405 with Allow for unsupported methods and let middleware handle CORS.

- Send `{password,nonce?}`. The response is `204`.
- Use the caller JWT and optional numeric Supabase nonce (6 to 10 digits) to update the password. Require the signup password policy and surface provider reauthentication errors. GoTrue revokes other sessions. Rate-limit by actor and auth IP.
- Test route registration, strict input, status, guard and forbidden methods.
