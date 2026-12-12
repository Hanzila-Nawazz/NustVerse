# `infra/minio/init.sh`

## Idempotent bootstrap contract
POSIX shell set -eu, use supplied pinned mc image and env MINIO_ENDPOINT_URL/MINIO_ROOT_USER/
MINIO_ROOT_PASSWORD; never echo credentials. Wait bounded 60s for local MinIO then configure alias,
mb --ignore-existing quarantine/resources from env names; anonymous set none for both. Exact future client origins are configured by MINIO_API_CORS_ALLOW_ORIGIN on the MinIO server.
The pinned MinIO supports global CORS, not per-bucket CORS configuration. Browser PUT/GET/HEAD must
allow signed Content-Type/Content-Length. Verify actual preflight headers locally.
Create separate least-privilege API and scanner policies/credentials supplied via env (API writes quarantine,
HEAD/deletes authorized objects and signs clean reads; scanner reads quarantine and copies/deletes clean).
Never reuse root keys as runtime storage credentials. No bucket public reads/listing, no expiry lifecycle that
could delete active revisions/clean copies. Never remove bucket/volume. Validate policies with local synthetic
PUT replay/expiry tests before accepting upload immutability contract. Failed init exits nonzero.

API bucketExists and scanner missing-key probes require private ListBucket/GetBucketLocation grants.
These credentials are server-only; anonymous bucket and object access remains denied. No public list route exists.

## Content checks

Provision the content-check identity with s3:GetObject on the clean bucket only and a username distinct from bootstrap, API and scanner.

On Kubernetes both `MINIO_BACKUP_ACCESS_KEY` and `MINIO_BACKUP_SECRET_KEY` provision
a separate get/list identity for the two private buckets. The backup identity cannot
modify objects or use administrative operations.

## Profile avatars - 12 December 2026
Creates a third private bucket from `STORAGE_AVATAR_BUCKET` (default `avatars`; must differ from quarantine and clean) with anonymous access set to none. The next-api policy adds GetObject, PutObject and DeleteObject on that bucket's objects only, so the API can copy checked avatar bytes out of quarantine without gaining write access to scanned resource files. Scanner and content-check identities get no avatar access. The optional backup reader can list and read the avatar bucket. Abandoned avatar uploads in quarantine use the same key shape as resource uploads, so a prefix lifecycle rule cannot target them; a sweeper is a recorded follow-up.
