# `frontend/tests/smoke.mjs`

Start the standalone server on an ephemeral loopback port with no service credentials. Verify process health, all 33 OpenAPI operations, offline Swagger/CSP, gzip, unknown paths, method rejection and default private-route denial. Stop the child in finally.
