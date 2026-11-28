# `frontend/src/app/api/healthz/route.ts`

Export GET(): Response returning Response.json({status: "ok"}, {status: 200}).
Export dynamic = "force-dynamic". No authentication, cookies, network calls,
Supabase queries or secrets. This is frontend process liveness, used by its
Docker HEALTHCHECK and permitted by src/middleware.ts. Tests check 200 and JSON.
