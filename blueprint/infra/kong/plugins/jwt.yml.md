# Blueprint: `infra/kong/plugins/jwt.yml`

## Purpose
Kong declarative-config plugin stanza that enables **JWT authentication** on all routes in the NustVerse gateway. Every request to a protected upstream (identity-catalogue, resource, moderation-search) must carry a valid `Authorization: Bearer <token>` header signed by Supabase Auth. Kong validates the token signature, expiry, and issuer before forwarding the request; unauthenticated requests are rejected at the gateway with `401 Unauthorized` before they reach any service. The `/health` endpoints and the Supabase Auth webhook (`/auth-hook`) are explicitly excluded.

---

## File location

```
infra/kong/plugins/jwt.yml
```

Loaded via the `plugins` section of `infra/kong/kong.yml` using Kong's DB-less (declarative) mode.

---

## Connections to other files

| File | Relationship |
|---|---|
| `infra/kong/kong.yml` | Root declarative config; references this stanza via `_format_version` merge or `!include` |
| `infra/kong/plugins/rate-limiting.yml` | Sibling plugin; both are applied at the global or service level |
| `services/pkg/middleware/auth.go` | Each backend service **also** validates the JWT (defence-in-depth); Kong and backend share the same `JWT_SECRET` / JWKS |
| `infra/.env.example` | Documents `KONG_JWT_SECRET` / Supabase JWT public key |
| `infra/docker-compose.yml` | Mounts `infra/kong/` into the Kong container |

---

## Declarative YAML

```yaml
# infra/kong/plugins/jwt.yml
# Kong >= 3.4 declarative format.
# Applied globally; individual routes listed in kong.yml override with
# `plugins: []` to bypass JWT for public endpoints (/health, /auth-hook).

_format_version: "3.0"

plugins:
  - name: jwt
    enabled: true
    config:
      # Where to look for the token.
      uri_param_names: []          # never accept token as query param (SEC1)
      cookie_names: []             # never accept token from cookie
      header_names:
        - authorization            # Bearer <token>
      key_claim_name: iss          # claim used to look up the Consumer key record
      claims_to_verify:
        - exp                      # reject expired tokens
        - nbf                      # reject not-yet-valid tokens (optional field)
      anonymous: ~                 # null = hard-block unauthenticated requests
      run_on_preflight: false      # don't challenge CORS preflight

      # Supabase issues HS256 tokens; the secret is the project JWT secret.
      # In DB-less mode Kong loads consumers + JWT credentials at startup.
      # See: kong.yml consumers section for the supabase-jwt-consumer entry.
      maximum_expiration: 86400    # reject tokens with exp > 24 h from now (AUTH3)
```

---

## Consumer + credential stanza (included in `kong.yml`)

```yaml
consumers:
  - username: supabase-auth
    jwt_secrets:
      - key: "{{ env SUPABASE_JWT_ISS }}"   # issuer claim value, e.g. https://<project>.supabase.co/auth/v1
        algorithm: HS256
        secret: "{{ env SUPABASE_JWT_SECRET }}"
```

> [!IMPORTANT]
> `SUPABASE_JWT_SECRET` is the **JWT secret** from the Supabase project settings, **not** the service-role key. Never commit the real value; use `infra/.env.example` for the template and inject at runtime.

---

## Routes that bypass JWT

Declared in `kong.yml` by setting `plugins: []` on specific routes:

| Route | Reason |
|---|---|
| `GET /health` (all services) | Liveness/readiness probes must work without auth (REL1) |
| `POST /identity/auth-hook` | Called by Supabase Auth server-side with its own shared secret (AUTH1) |

---

## Request flow

```
Browser → Kong (port 443/80)
        ↓ jwt plugin: extract Authorization: Bearer <token>
        ↓ verify HS256 signature with SUPABASE_JWT_SECRET
        ↓ verify exp, nbf, iss matches consumer key
        ↓ 401 if invalid  ───────────────────────────────→ client
        ↓ forward with X-Authenticated-User: <sub>  (UUID)
        ↓ forward with X-User-Role: <role>           (from app_metadata)
Upstream service (additional RBAC in middleware/auth.go)
```

Kong sets `X-Authenticated-User` to the token's `sub` claim (Supabase Auth user UUID) and `X-User-Role` to the `role` claim from `app_metadata`. Services trust these headers **only when** received from the internal network.

---

## Status codes returned by this plugin

| Code | Condition |
|---|---|
| `401 Unauthorized` | Missing, malformed, expired, or signature-invalid token |
| `403 Forbidden` | Token valid but no matching consumer (`anonymous` is null) |

Response body (Kong default):
```json
{ "message": "Unauthorized" }
```
or
```json
{ "message": "Invalid authentication credentials" }
```

---

## Config / env vars

| Variable | Description |
|---|---|
| `SUPABASE_JWT_SECRET` | HS256 signing secret from Supabase project settings |
| `SUPABASE_JWT_ISS` | Issuer claim value, e.g. `https://<ref>.supabase.co/auth/v1` |

---

## Error handling

- If `SUPABASE_JWT_SECRET` is missing at Kong startup in DB-less mode, Kong **fails to start**. Inject it as a Docker/k8s secret and reference it via `{{ env ... }}` in the declarative config.
- Token clock-skew tolerance is not configured; services and Kong are expected to run with NTP-synchronised clocks.

---

## Test notes

- Load declarative config into a local Kong container (`kong config db_import kong.yml`); verify `kong config parse` exits 0.
- Send a request with no token → assert `401`.
- Send a request with an expired Supabase token → assert `401`.
- Send a request with a valid short-lived test token → assert `200` from upstream health endpoint.
- Send a request to `GET /health` with no token → assert `200` (bypassed).
- Confirm `X-Authenticated-User` header arrives at the upstream with the correct UUID.
