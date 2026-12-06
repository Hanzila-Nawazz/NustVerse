# `infra/kong/render.py`

## Offline renderer
Python3 standard library only, main() reads required env/config template and writes supplied output path.
No subprocess, network, remote JWKS or secret printing. Build structured declarative config for routes in
kong.yml.md; JSON output is valid YAML and avoids interpolation/escaping injection. Validate algorithm,
issuer, ports, origins, Redis credentials and key JSON shape. Reject missing placeholders and malformed input;
no expression eval. Write atomic temp+rename with 0600 under same filesystem. Init job shares config volume
with Kong uid-readable file, then exits; never print rendered config in CI or command output.
Tests with synthetic secrets containing quotes/newlines, wrong algorithm/missing fields, anchored exception
paths/methods, all upstreams next-api:3000, no old Go service hosts, file mode and zero network calls.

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
