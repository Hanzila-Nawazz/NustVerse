# `infra/minio/init.sh`

## Idempotent bootstrap contract
POSIX shell set -eu, use supplied pinned mc image and env MINIO_ENDPOINT_URL/MINIO_ROOT_USER/
MINIO_ROOT_PASSWORD; never echo credentials. Wait bounded 60s for local MinIO then configure alias,
mb --ignore-existing quarantine/resources from env names; anonymous set none for both. CORS exact future
client origins permits PUT/GET/HEAD with signed Content-Type/Content-Length, exposes safe ETag only.
Create separate least-privilege API and scanner policies/credentials supplied via env (API writes quarantine,
HEAD/deletes authorized objects and signs clean reads; scanner reads quarantine and copies/deletes clean).
Never reuse root keys as runtime storage credentials. No bucket public reads/listing, no expiry lifecycle that
could delete active revisions/clean copies. Never remove bucket/volume. Validate policies with local synthetic
PUT replay/expiry tests before accepting upload immutability contract. Failed init exits nonzero.
