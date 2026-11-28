# `infra/kong/plugins/jwt.yml`

**Purpose**: JWT plugin configuration fragment for Kong.

## Configuration

```yaml
name: jwt
config:
  key_claim_name: sub
  claims_to_verify:
    - exp
  secret_is_base64: false
  # Supabase HS256 secret is set via environment variable SUPABASE_JWT_SECRET
  # injected into Kong at startup, not hardcoded here
```

## Notes
- The plugin verifies the JWT signature using the Supabase HS256 secret (from env).
- `exp` claim is verified to reject expired tokens.
- Routes tagged `public` (health checks) bypass this plugin.
- Each Go service also verifies the JWT internally as defence-in-depth (SEC2).
