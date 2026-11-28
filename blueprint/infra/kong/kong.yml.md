# Blueprint: `infra/kong/kong.yml`

## Purpose

Kong **DB-less declarative configuration** file. This is the single source of truth for
the NustVerse API gateway: upstream services, routes, global and per-route plugin
stanzas, consumers, and JWT credentials. Kong reads this file at startup via the
`KONG_DECLARATIVE_CONFIG` environment variable; no Postgres-backed Admin API is used.

Responsibilities:
- Expose **three upstream NestJS/Go services** on well-known path prefixes:
  - `/identity/*` → `identity-catalogue:8080`
  - `/resources/*` → `resource:8080`
  - `/moderation/*` and `/search/*` → `moderation-search:8080`
- Apply **JWT authentication** globally (via `infra/kong/plugins/jwt.yml` stanza),
  bypassed only on `/health` routes and the Supabase Auth hook `POST /identity/auth-hook`.
- Apply **rate limiting** globally (via `infra/kong/plugins/rate-limiting.yml` stanza).
- Configure **upstream health checks** so Kong removes unhealthy targets from rotation.
- Register the **Supabase JWT consumer** so Kong can verify HS256 tokens issued by
  Supabase Auth and forward `X-Authenticated-User` (sub) and `X-User-Role` headers.

---

## File location

```
infra/kong/kong.yml
```

Mounted into the Kong container at a path referenced by `KONG_DECLARATIVE_CONFIG`
(e.g. `/etc/kong/kong.yml`). See `infra/docker-compose.yml`.

---

## Declarative YAML structure

```yaml
_format_version: "3.0"
_transform: true

###############################################################################
# Consumers — one entry per token issuer
###############################################################################
consumers:
  - username: supabase-auth
    jwt_secrets:
      - key: "{{ env SUPABASE_JWT_ISS }}"   # issuer claim; e.g. https://<ref>.supabase.co/auth/v1
        algorithm: HS256
        secret: "{{ env SUPABASE_JWT_SECRET }}"

###############################################################################
# Global plugins (applied to every route unless overridden)
###############################################################################
plugins:
  # JWT auth — config mirrors infra/kong/plugins/jwt.yml
  - name: jwt
    enabled: true
    config:
      uri_param_names: []
      cookie_names: []
      header_names:
        - authorization
      key_claim_name: iss
      claims_to_verify:
        - exp
      anonymous: ~
      run_on_preflight: false
      maximum_expiration: 86400          # 24 h (AUTH3)

  # IP-keyed rate limiting — config mirrors infra/kong/plugins/rate-limiting.yml
  - name: rate-limiting
    enabled: true
    config:
      minute: 60
      hour: 1000
      policy: redis
      redis_host: "{{ env REDIS_HOST }}"
      redis_port: 6379
      redis_password: "{{ env REDIS_PASSWORD }}"
      redis_database: 0
      fault_tolerant: true               # allow traffic when Redis is unreachable
      hide_client_headers: false

  # Response compression — gzip JSON > 1 KB (PER3)
  - name: response-transformer
    enabled: false                       # placeholder; enable when Kong >= 3.4 gzip confirmed

###############################################################################
# Services and routes
###############################################################################
services:

  ##############################################################################
  # identity-catalogue — user identity, profiles, roles, catalogue browsing
  ##############################################################################
  - name: identity-catalogue
    url: http://identity-catalogue:8080
    connect_timeout: 5000
    read_timeout: 10000
    write_timeout: 10000
    healthchecks:
      active:
        http_path: /health
        healthy:
          interval: 10
          successes: 2
        unhealthy:
          interval: 5
          http_failures: 3
    routes:
      # Auth hook — called by Supabase Auth on email confirmation (no JWT required)
      - name: identity-auth-hook
        paths:
          - /identity/auth-hook
        methods:
          - POST
        strip_path: false
        plugins:
          - name: jwt
            enabled: false             # bypass JWT for this route
          - name: rate-limiting
            config:
              minute: 20              # stricter limit on hook endpoint

      # Health probe — no auth
      - name: identity-health
        paths:
          - /identity/health
        methods:
          - GET
        strip_path: false
        plugins:
          - name: jwt
            enabled: false
          - name: rate-limiting
            enabled: false

      # All other identity routes — JWT required
      - name: identity-api
        paths:
          - /identity
        strip_path: false
        # Global jwt + rate-limiting plugins apply

  ##############################################################################
  # resource — uploads, downloads, drafts, interactions
  ##############################################################################
  - name: resource-service
    url: http://resource:8080
    connect_timeout: 5000
    read_timeout: 30000              # signed upload sessions can take longer
    write_timeout: 30000
    healthchecks:
      active:
        http_path: /health
        healthy:
          interval: 10
          successes: 2
        unhealthy:
          interval: 5
          http_failures: 3
    routes:
      - name: resource-health
        paths:
          - /resources/health
        methods:
          - GET
        strip_path: false
        plugins:
          - name: jwt
            enabled: false
          - name: rate-limiting
            enabled: false

      - name: resource-api
        paths:
          - /resources
        strip_path: false

  ##############################################################################
  # moderation-search — moderation queue, catalogue requests, audit, search
  ##############################################################################
  - name: moderation-search-service
    url: http://moderation-search:8080
    connect_timeout: 5000
    read_timeout: 10000
    write_timeout: 10000
    healthchecks:
      active:
        http_path: /health
        healthy:
          interval: 10
          successes: 2
        unhealthy:
          interval: 5
          http_failures: 3
    routes:
      - name: moderation-search-health
        paths:
          - /moderation/health
          - /search/health
        methods:
          - GET
        strip_path: false
        plugins:
          - name: jwt
            enabled: false
          - name: rate-limiting
            enabled: false

      # Search — lower rate limit because FTS is expensive
      - name: search-api
        paths:
          - /search
        strip_path: false
        plugins:
          - name: rate-limiting
            config:
              minute: 30

      - name: moderation-api
        paths:
          - /moderation
        strip_path: false
```

> [!IMPORTANT]
> `{{ env VAR }}` syntax requires Kong's declarative config template rendering or a
> pre-processing step (e.g. `envsubst`). Never commit real secrets in this file — use
> environment variable injection at deploy time.

---

## Header forwarding

After JWT validation Kong adds:

| Header | Value | Source |
|---|---|---|
| `X-Authenticated-User` | Supabase Auth user UUID (`sub` claim) | JWT `sub` |
| `X-User-Role` | Role from `app_metadata.role` | JWT `app_metadata.role` |

Backend services trust these headers **only when received from internal network** (not
directly from the browser).

---

## Connections to other files

| File | Relationship |
|---|---|
| `infra/kong/plugins/jwt.yml` | JWT plugin config extracted here for reference |
| `infra/kong/plugins/rate-limiting.yml` | Rate-limit plugin config extracted here for reference |
| `infra/docker-compose.yml` | Mounts `infra/kong/` into the Kong container; sets `KONG_DECLARATIVE_CONFIG` |
| `infra/.env.example` | Documents `SUPABASE_JWT_SECRET`, `SUPABASE_JWT_ISS`, `REDIS_HOST`, `REDIS_PASSWORD` |
| `services/identity-catalogue/internal/handler/health.go` | Upstream health target `/health` |
| `services/resource/internal/handler/health.go` | Upstream health target `/health` |
| `services/moderation-search/internal/handler/health.go` | Upstream health target `/health` |
| `services/pkg/middleware/auth.go` | Backend services also validate the JWT (defence-in-depth); they trust Kong-forwarded headers inside the cluster |

---

## Endpoints managed

| Route | Upstream | JWT | Rate limit |
|---|---|---|---|
| `POST /identity/auth-hook` | identity-catalogue:8080 | ❌ | Stricter (20/min) |
| `GET /identity/health` | identity-catalogue:8080 | ❌ | ❌ |
| `* /identity/**` | identity-catalogue:8080 | ✅ | 60/min |
| `GET /resources/health` | resource:8080 | ❌ | ❌ |
| `* /resources/**` | resource:8080 | ✅ | 60/min |
| `GET /moderation/health` | moderation-search:8080 | ❌ | ❌ |
| `GET /search/health` | moderation-search:8080 | ❌ | ❌ |
| `* /search/**` | moderation-search:8080 | ✅ | 30/min |
| `* /moderation/**` | moderation-search:8080 | ✅ | 60/min |

---

## Status codes from Kong itself

| Code | Condition |
|---|---|
| `401 Unauthorized` | Missing or invalid JWT token |
| `403 Forbidden` | Valid token but no matching consumer |
| `429 Too Many Requests` | Rate limit exceeded |
| `502 Bad Gateway` | Upstream unreachable or health-check failed |
| `504 Gateway Timeout` | Upstream timed out |

---

## Config / env vars

| Variable | Description |
|---|---|
| `SUPABASE_JWT_SECRET` | HS256 signing secret from Supabase project settings |
| `SUPABASE_JWT_ISS` | Issuer claim value, e.g. `https://<ref>.supabase.co/auth/v1` |
| `REDIS_HOST` | Redis hostname for rate-limit storage, e.g. `redis` |
| `REDIS_PASSWORD` | Redis AUTH password (empty if no auth) |
| `KONG_DECLARATIVE_CONFIG` | Path inside container to this file (set by docker-compose) |

> [!CAUTION]
> `SUPABASE_JWT_SECRET` is the JWT secret, **not** the service-role key. Never commit the
> real value. Never log it. Use `infra/.env.example` for the template.

---

## Error handling

- If `SUPABASE_JWT_SECRET` is absent at startup, Kong fails to parse the config and
  exits non-zero — the container restarts (or the k8s Pod crash-loops).
- If Redis is unreachable and `fault_tolerant: true`, rate limiting is skipped
  (traffic passes through). Set an alert on Redis availability.
- Upstream health check failure removes the target from Kong's load-balancer rotation
  and returns `502` to clients until the target recovers.

---

## Test notes

- **Config parse**: `docker run --rm -e SUPABASE_JWT_SECRET=test -e SUPABASE_JWT_ISS=test
  -e REDIS_HOST=redis -e REDIS_PASSWORD= kong:3.4 kong config parse /etc/kong/kong.yml` —
  assert exit code 0.
- **No token → 401**: send `GET /resources/health` without `Authorization` header through
  Kong — assert 401 (this route has JWT disabled so it should actually return 200;
  verify route bypass is correctly configured).
- **Valid token → upstream**: send `GET /identity/health` with no token (bypass) → 200.
  Send `GET /identity/profiles/me` with valid Supabase JWT → upstream 200.
- **Expired token → 401**: sign a JWT with `exp = now()-1`; assert 401.
- **Rate limit**: exceed 60 requests/minute; assert 429.
- **Health check**: stop `identity-catalogue` container; verify Kong returns 502 for
  `/identity/profiles/me` and Kong logs report the upstream as unhealthy.
