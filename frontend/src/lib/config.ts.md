# `frontend/src/lib/config.ts`

## Exports and dependencies
Import server-only and zod. Export type Config, getConfig():Config, resetConfigForTest():void.
Lazy validated singleton, never read required secrets during next build/import. APP_ENV local/staging/production.
Map exact env keys from infra/.env.example.md: PostgreSQL pool/TLS, Supabase URL/anon key/issuer/audience/
JWKS or explicitly local HS256, webhook signing secret, Redis, NATS and private MinIO credentials/endpoints,
CORS origins, request deadlines, search logging. No NEXT_PUBLIC_* or Next config env injection.
Use `SUPABASE_JWKS_URL` over HTTPS outside local development and omit `SUPABASE_JWT_SECRET`
in JWKS mode. `SUPABASE_JWT_ALGORITHMS` is a comma-separated allowlist of ES256 and RS256
that defaults to ES256. The local shared secret requires a minimum of 32 characters.
Defaults: 20 API pool slots, statement timeout 5s, request deadline 15s, auth requests 10s, JSON 64KiB,
NATS publish 2s, upload <=10m/download <=5m, status cache <=15s. Worker process has separate role DSNs.
Reject URL credentials printed in errors; HTTPS/TLS mandatory outside local; exact issuer independent from
container URL. STORAGE_PROVIDER=minio only in this architecture, preserve relational provider abstraction.
Do not demand SMTP or ClamAV env in Next. Do not require DB/NATS connectivity to build or generate spec.
Tests: missing values named without values, invalid limits/provider, TLS/issuer rules, lazy build, redaction.

## API core phase clarification
Added DB_CA_CERT for verified private-CA TLS, API_PRIVATE_ROUTES_ENABLED (false by default), and optional TRUSTED_PROXY_SECRET (at least 32 characters) for ingress-authenticated rate identity. No header enables private routes. DB owner usernames postgres/supabase_admin are refused. API examples live in frontend/.env.example; no service-role key is accepted.

## Runtime settings

Business policy is read from app_settings. The process environment carries dependency credentials, connection options and deployment safety limits.

## Profile avatars - 12 December 2026
`STORAGE_AVATAR_BUCKET` defaults to `avatars` and must differ from `STORAGE_QUARANTINE_BUCKET` and `STORAGE_CLEAN_BUCKET`; a shared name fails configuration validation.
