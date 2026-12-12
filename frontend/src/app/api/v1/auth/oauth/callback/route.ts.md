# `frontend/src/app/api/v1/auth/oauth/callback/route.ts`

POST /api/v1/auth/oauth/callback (`finishAzureOAuth`)

Exchanges the one-time code and verifier with Supabase. Returns session tokens after the NUST tenant, exact email domain and verified identity checks. Uses the public Auth rate bucket. Other methods return 405.
