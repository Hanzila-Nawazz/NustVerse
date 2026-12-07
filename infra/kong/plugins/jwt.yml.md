# `infra/kong/plugins/jwt.yml`

## Exact JWT policy
Apply JWT plugin only to protected Next routes, claims_to_verify:[exp], run_on_preflight:false,
no anonymous consumer or query/cookie token fallback. Authorization Bearer only; prevent token logging.
With `APP_ENV=local` and no JWKS URL, use HS256 and `key_claim_name: iss`. The single
credential matches `SUPABASE_JWT_ISSUER` and receives its secret from `SUPABASE_JWT_SECRET`.

In hosted mode, the renderer fetches `SUPABASE_JWKS_URL` over HTTPS at pod startup.
`SUPABASE_JWT_ALGORITHMS` defaults to ES256 and can also allow RS256. Each eligible JWK
produces one credential with `key_claim_name: kid` on the plugin and its algorithm and
PEM public key on the credential. Kong 3.9.1 stores either public-key type in the
`rsa_public_key` field. Next independently checks the protected header key ID, issuer and
audience. Roll Kong after the provider publishes a changed key set. See the
[AKS runbook](../../../docs/deploy/AZURE_AKS.md#3-prepare-supabase-and-gmail) for rotation.
