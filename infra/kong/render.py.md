# `infra/kong/render.py`

## Declarative config renderer
Python 3 reads environment and templates and writes structured JSON to the supplied path.
In JWKS mode, fetch the configured URL once with a bounded timeout and response size,
without following redirects. Require HTTPS outside local development. Use cryptography
to validate supported public signing keys and serialize them as PEM. Reject malformed or
duplicate eligible keys and sets without a supported key. See plugins/jwt.yml.md.
Validate issuer, ports, origins and Redis credentials. Keep local shared-secret rendering
offline. Write atomic temp+rename with mode 0600 under the same filesystem. The init job shares its config volume
with Kong uid-readable file, then exits; never print rendered config in CI or command output.
Tests with synthetic secrets containing quotes/newlines, wrong algorithm/missing fields, anchored exception
paths/methods, all API upstreams next-api:3000, file mode, offline local rendering and
simulated public JWKS responses.

Developer handoff: anchored /api/docs/?$ joins operations-public GET and public-method-fallback routes,
sharing docs' 120/minute IP limit without JWT. Do not allow /api/docs/extra or alter private-route blocks.

## Runtime settings

The gateway applies KONG_API_IP_CEILING to proxied API routes. Next applies admin-configured business limits after JWT validation. Public documentation keeps its separate fixed gateway ceiling.

## Kubernetes storage host

If `KONG_STORAGE_HOST` is set, require a distinct `KONG_API_HOST`,
`KONG_STORAGE_UPSTREAM=https://minio:9000` and a PEM `KONG_STORAGE_CA_FILE`.
Bind API routes and API plugins to the API host/service. The storage service forwards
only object-key-shaped quarantine PUT, clean GET and corresponding preflight paths.
Preserve Host and the request path for SigV4 and verify the MinIO upstream certificate.

The exact password-reset POST route is public. The fallback allows method rejection, and the verified account actions use the JWT-protected route.

## Profile avatars - 12 December 2026
With `KONG_STORAGE_HOST` set, the `storage-get` route also matches `/avatars/<uuid>/<uuid>` (two segments only) for signed avatar GETs. The bucket name is fixed to `avatars` like `quarantine` and `resources`; keep `STORAGE_AVATAR_BUCKET` at its default in AKS.
