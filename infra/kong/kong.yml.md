# `infra/kong/kong.yml`

## Purpose
One DB-less Kong 3.7 template, rendered locally by infra/kong/render.py into the
private kong-config volume before Kong starts. Kong does not expand shell variables
or support !include in declarative YAML. Plugin Markdown siblings document the
same stanzas; they are not loaded independently. No internal auth hook is public.

## Template contents
Placeholders below are whole YAML values. The renderer JSON-quotes strings and
validates typed values before substitution. Never mount this unrendered template
as KONG_DECLARATIVE_CONFIG.

```yaml
_format_version: "3.0"
_transform: true
consumers:
  - username: supabase-auth
    jwt_secrets:
      - key: ${SUPABASE_JWT_ISSUER}
        algorithm: HS256
        secret: ${SUPABASE_JWT_SECRET}
services:
  - name: identity-catalogue
    url: http://identity-catalogue:8081
    connect_timeout: 5000
    read_timeout: 30000
    write_timeout: 30000
    routes:
      - name: registration-domain-hints
        paths: ["~/api/v1/auth/allowed-domains$"]
        methods: [GET]
        regex_priority: 200
        strip_path: false
      - name: identity-api
        paths:
          - "~/api/v1/(catalogue(/|$)|users/|me/(profile$|batch$|support-requests$|catalogue-requests$)|admin/(campuses|schools|programmes|courses|instructors|terms|offerings|resource-types|domains|tags|users|support-requests|audit-logs|stats)(/|$))"
        regex_priority: 100
        strip_path: false
        plugins:
          - name: jwt
            config: &jwt
              header_names: [authorization]
              uri_param_names: []
              cookie_names: []
              key_claim_name: iss
              claims_to_verify: [exp, nbf]
              run_on_preflight: false
  - name: resource
    url: http://resource:8082
    connect_timeout: 5000
    read_timeout: 30000
    write_timeout: 30000
    routes:
      - name: resource-api
        paths:
          - "~/api/v1/(resources(/|$)|me/(upload-quota|resources|bookmarks)$)"
        regex_priority: 100
        strip_path: false
        plugins:
          - name: jwt
            config: *jwt
  - name: moderation-search
    url: http://moderation-search:8083
    connect_timeout: 5000
    read_timeout: 30000
    write_timeout: 30000
    routes:
      - name: search-api
        paths: ["~/api/v1/search(/|$)"]
        regex_priority: 150
        strip_path: false
        plugins:
          - name: jwt
            config: *jwt
          - name: rate-limiting
            config:
              minute: 60
              policy: redis
              limit_by: ip
              redis_host: ${REDIS_HOST}
              redis_port: ${REDIS_PORT}
              redis_password: ${REDIS_PASSWORD}
              redis_database: ${REDIS_DB}
              redis_ssl: ${REDIS_TLS}
              redis_ssl_verify: true
              redis_timeout: 2000
              fault_tolerant: true
              hide_client_headers: false
      - name: moderation-api
        paths:
          - "~/api/v1/(moderation(/|$)|me/(notifications(/|$)|notification-preferences$|course-follows$)|courses/[^/]+/follow$|admin/(moderation/escalated$|resources(/|$)|no-result-queries$))"
        regex_priority: 100
        strip_path: false
        plugins:
          - name: jwt
            config: *jwt
plugins:
  - name: rate-limiting
    config:
      minute: 300
      policy: redis
      limit_by: ip
      redis_host: ${REDIS_HOST}
      redis_port: ${REDIS_PORT}
      redis_password: ${REDIS_PASSWORD}
      redis_database: ${REDIS_DB}
      redis_ssl: ${REDIS_TLS}
      redis_ssl_verify: true
      redis_timeout: 2000
      fault_tolerant: true
      hide_client_headers: false
```

## Boundaries
Every upstream sees the original /api/v1 path (strip_path=false). Query parameters
are preserved. More specific admin moderation/resources/analytics routes never hit
identity's administrator catalogue routes. APIs provide CORS and gzip above 1 KiB.
Supabase Auth remains direct; only allowed-domain hints are public API routes.
No frontend catch-all, internal hook, /healthz, /readyz or Kong admin route is public.
Compose and Kubernetes probe upstreams directly on 8081/8082/8083 and workers on 8080.
Backend middleware verifies JWT independently and hydrates roles from user_roles;
client X-User-Role or X-Authenticated-User headers have no authorization authority.

The shown Kong JWT credential is for the local HS256 signing mode. Backend JWKS
support does not imply Kong can dynamically consume JWKS. Before asymmetric hosted
signing is enabled, choose and test a compatible gateway verification setup with the
team; do not bypass backend verification or claim the shown HS256 config supports it.
No hosted service is contacted in this phase.

## Test notes
Render with synthetic local secrets, parse with local YAML tooling and Kong's config
parser, then exercise one route per owner, public hints without JWT, protected routes
without JWT (401), overlapping admin prefixes, and internal hook rejection (404).
Malformed secrets/unknown placeholders abort rendering without logging values.
Runtime smoke tests require implemented services; this phase validates documents only.
