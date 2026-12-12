# `infra/kong/kong.yml`

## Declarative configuration contract
_format_version: "3.0", database off. One service name next-api, url http://next-api:3000,
connect_timeout5000/read_timeout15000/write_timeout15000. preserve_host false, strip_path false, retries0 for the shared service, including safe reads; this avoids mutation replay without another upstream.
Admin listener off; only local127.0.0.1:8000 published. HTTPS required for deployment.

Routes in descending priority, anchored regex paths (Kong ~ prefix), methods explicitly limited:
1. blocked-internal: ^/api/v1/(auth/hooks/before-user-created|readyz)$, every method,
   request-termination404; no hook leak through public auth exceptions.
2. auth-public: exact /auth/allowed-domains GET and POST paths for registration, login, refresh, verification, resend, password reset,
   and the exact OAuth paths /auth/oauth/azure/start and /auth/oauth/callback
   under /api/v1, no JWT plugin, shared Redis10/min/IP on mutation; domain hints120/min.
3. operations-public: GET /api/v1/(healthz|openapi.json|docs), no JWT; bounded rate except probes.
4. protected-api: prefix /api/v1, JWT signature check and exp claim, Redis120/min/IP;
   search exact path route with same JWT and60/min/IP, download/preview sign routes60/min/actor in Next.
No path rewriting. Every upstream route goes to next-api; there are no Go upstreams, UI routes or /auth/callback.
OPTIONS CORS handled globally before auth using exact CORS_ALLOWED_ORIGINS; do not require a JWT for
valid preflight. Unknown paths/methods reach Next standard404/405, never an authentication bypass for
known protected operations. Next independently checks JWT, issuer/audience, roles and DB state.

Use plugins jwt/rate-limiting/cors/response-transformer/request-termination/post-function supplied by the selected Kong
image. JWT details in plugins/jwt.yml.md; rate limits in plugins/rate-limiting.yml.md. Declarative template
contains no real keys; render.py adds the configured JWT credentials to the private runtime config.
Hosted credentials come from the public JWKS at pod startup. No env placeholders left in
Kong YAML, no assumption Kong itself expands them. Secrets never sent in upstream x-consumer headers.

Tests: route matrix from ENDPOINTS for every method, protected without JWT401, expired JWT401,
public onboarding/session succeeds, webhook/readyz404 via proxy but reachable only on private network,
path unchanged, search60, default120, safe forwarded IP trust, no external Kong admin access.

Runtime template is JSON-valid YAML. Renderer adds explicit public-method fallback routes returning Next405
and a bundled post-function after JWT handling to overwrite trusted client identity and strip consumer headers.
Gateway trusts no upstream proxy IPs in this local phase. The proxy secret must be32-128 URL-safe characters.

Kong3.9 requires regex declarations to begin ~/ (not ~^/). Compose selects the traditional router,
whose ngx.re matching uses the anchored a option. Tests model this with re.match and probe prefix spoofing.
The pinned Kong image uses uid1001, so renderer output remains0600 owned by1001.
