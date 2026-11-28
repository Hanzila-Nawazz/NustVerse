# `infra/kong/kong.yml`

## Declarative configuration contract
_format_version: "3.0", database off. One service name next-api, url http://next-api:3000,
connect_timeout5000/read_timeout15000/write_timeout15000. preserve_host false, strip_path false, retries1
only for safe reads (disable proxy retries for mutation requests to prevent unaudited replay).
Admin listener off; only local127.0.0.1:8000 published. HTTPS required for deployment.

Routes in descending priority, anchored regex paths (Kong ~ prefix), methods explicitly limited:
1. blocked-internal: ^/api/v1/(auth/hooks/before-user-created|readyz)$, every method,
   request-termination404; no hook leak through public auth exceptions.
2. auth-public: exact /auth/allowed-domains GET and /auth/register|login|refresh|verify|resend POST
   under /api/v1, no JWT plugin, shared Redis10/min/IP on mutation; domain hints120/min.
3. operations-public: GET /api/v1/(healthz|openapi.json|docs), no JWT; bounded rate except probes.
4. protected-api: prefix /api/v1, JWT signature check and exp claim, Redis120/min/IP;
   search exact path route with same JWT and60/min/IP, download/preview sign routes60/min/actor in Next.
No path rewriting. Every upstream route goes to next-api; there are no Go upstreams, UI routes or /auth/callback.
OPTIONS CORS handled globally before auth using exact CORS_ALLOWED_ORIGINS; do not require a JWT for
valid preflight. Unknown paths/methods reach Next standard404/405, never an authentication bypass for
known protected operations. Next independently checks JWT, issuer/audience, roles and DB state.

Use plugins jwt/rate-limiting/cors/response-transformer/request-termination supplied by the selected Kong
image. JWT details in plugins/jwt.yml.md; rate limits in plugins/rate-limiting.yml.md. Declarative template
contains no real keys; render.py injects env safely into private runtime config. No env placeholders left in
Kong YAML, no assumption Kong itself expands them. Secrets never sent in upstream x-consumer headers.

Tests: route matrix from ENDPOINTS for every method, protected without JWT401, expired JWT401,
public onboarding/session succeeds, webhook/readyz404 via proxy but reachable only on private network,
path unchanged, search60, default120, safe forwarded IP trust, no external Kong admin access.
