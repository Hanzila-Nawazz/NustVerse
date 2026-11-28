# `infra/kong/plugins/jwt.yml`

Reference stanza for route-scoped Kong JWT authentication in kong.yml.md. Do not
load this as a separate declarative file or use !include. A single rendered root
config owns consumers and protected routes; a global JWT plugin would block the
public allowed-domain hint endpoint.

```yaml
name: jwt
config:
  header_names: [authorization]
  uri_param_names: []
  cookie_names: []
  key_claim_name: iss
  claims_to_verify: [exp, nbf]
  run_on_preflight: false
```

Local consumer credentials use algorithm HS256, key SUPABASE_JWT_ISSUER and secret
SUPABASE_JWT_SECRET. The renderer injects env values safely. Kong does not supply
application roles or trusted user UUID headers. Backends independently validate
issuer, audience, signature and expiry, then read roles from public.user_roles.
No global plugin bypass tricks such as plugins: [] are used.
GET /api/v1/auth/allowed-domains omits JWT; internal auth hooks are not gateway routes.
Probes use direct upstream /healthz and /readyz. The 24h verification-link lifetime
is a Supabase Auth rule, not an API JWT maximum-expiration setting.
Hosted asymmetric/JWKS gateway configuration remains a team release gate as recorded
in kong.yml.md. Test synthetic valid, missing, expired, invalid-signature JWTs locally.
