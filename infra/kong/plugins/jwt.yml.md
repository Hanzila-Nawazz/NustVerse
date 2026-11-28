# `infra/kong/plugins/jwt.yml`

## Exact JWT policy
Apply JWT plugin only to protected Next routes, claims_to_verify:[exp], run_on_preflight:false,
no anonymous consumer or query/cookie token fallback. Authorization Bearer only; prevent token logging.
Local APP_ENV=local: algorithm HS256, key_claim_name:iss, one consumer credential key equals exact
SUPABASE_JWT_ISSUER and secret SUPABASE_JWT_SECRET supplied only through renderer environment.
Production plan supports explicitly provisioned RS256 credentials with key_claim_name:kid; each approved
Auth public key kid maps to a jwt_secret key and rsa_public_key PEM, algorithm RS256. Configure active and
previous public keys during rotation, never private keys. Next verifies issuer/audience independently.
Do not claim built-in dynamic JWKS polling by Kong OSS JWT plugin. If Auth uses unsupported signing
algorithm (including unverified ES256/EdDSA setup), fail configuration; agree compatible Kong plugin/key
provisioning before rollout. Never silently disable gateway JWT or change Auth signing settings remotely.
KONG_JWT_ALGORITHM and KONG_JWT_PUBLIC_KEYS_JSON supplied by env (empty locally); no remote JWKS fetch
in renderer. Local JSON fixtures contain synthetic public keys only. Missing/invalid issuer/key/algorithm
fails rendering; no hosted verification authorized in this phase. Tests JWT tamper/expiry/rotation/kid matrix.
