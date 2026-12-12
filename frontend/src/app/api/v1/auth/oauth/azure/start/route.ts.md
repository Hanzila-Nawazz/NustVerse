# `frontend/src/app/api/v1/auth/oauth/azure/start/route.ts`

POST /api/v1/auth/oauth/azure/start (`startAzureOAuth`)

Accepts a browser origin from the API allow-list and an S256 PKCE challenge. Returns the Supabase Azure authorization URL. Uses the public Auth rate bucket. Other methods return 405.
