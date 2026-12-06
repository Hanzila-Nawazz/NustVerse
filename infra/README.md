# Local backend infrastructure

Run from the repository root. This stack uses only local Docker services and package/image registries.
It does not connect to the hosted Supabase project. JSON in `.yml` files is valid YAML and needs no YAML
library for rendering or offline validation. No Kubernetes resources are applied.

```sh
python3 infra/init-local.py
python3 infra/preflight.py
python3 -m venv /tmp/nustverse-infra-tests
/tmp/nustverse-infra-tests/bin/pip install --only-binary=:all: -r infra/kong/requirements.txt
/tmp/nustverse-infra-tests/bin/python -m unittest discover -s infra/tests -v
docker compose --env-file infra/.env.local -f infra/docker-compose.yml config -q
```

The initializer creates random credentials in ignored `infra/.env.local` with mode 0600. It refuses to
replace an existing file. The preflight rejects remote/owner DSNs and remote Auth, SMTP, NATS, storage and
Redis addresses. Do not print `docker compose config` or inspect container environments in shared logs.

Build **one image at a time**, checking free disk before each. The laptop needs at least 1.5 GiB of free
space before each build, plus space for the running database/object/signature volumes. Use the classic
builder when temporary multi-stage BuildKit cache would consume the remaining disk. The Dockerfiles
are multi-stage and runtime images contain only the standalone API or worker binary/runtime libraries.

```sh
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build next-api
docker image prune -f
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build file-check-worker
docker image prune -f
docker compose --env-file infra/.env.local -f infra/docker-compose.yml build content-check-worker
docker image prune -f
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build notification-worker
docker image prune -f
DOCKER_BUILDKIT=0 docker compose --env-file infra/.env.local -f infra/docker-compose.yml build minio-init
docker image prune -f
python3 infra/preflight.py --runtime
COMPOSE_PARALLEL_LIMIT=1 docker compose --env-file infra/.env.local -f infra/docker-compose.yml up -d --no-build
python3 infra/tests/smoke.py
python3 infra/tests/gateway.py
python3 infra/tests/srs_flows.py --report /tmp/nustverse-srs-flows.json
```

Only Kong `127.0.0.1:8000`, MinIO S3 `127.0.0.1:9000` and Mailpit `127.0.0.1:8025` are published.
Next, workers, Postgres, Auth, Redis, NATS monitoring and Kong admin have no public listener.
The backend network is internal and prevents API/worker/Auth/database egress. Kong, MinIO and Mailpit also
join a separate publishing network because Docker ignores host ports on internal-only networks. Their
telemetry/update/relay calls are disabled. Next and workers join only the private network. The private Auth proxy strips
`/auth/v1` for the official GoTrue binary; every application HTTP endpoint goes through Next.
The signed Auth hook and Next readiness are blocked by Kong, including trailing-slash variants.
Kong trusts no inbound proxy headers and overwrites the Next proxy secret/client IP after JWT processing.
The server-only secret prevents callers from selecting another API rate bucket. Mutation retries are disabled.

The Compose PostgreSQL 17.12 volume is independent of CLI-managed databases. Official Supabase Auth
creates and owns its real managed schema. A one-shot migration runner replays the existing immutable
migration files in order, recording versions and original SQL in the standard Supabase CLI history table within
each migration transaction. It compares SHA256 of stored/source SQL on replay. An advisory lock serializes runners. No CLI Studio/Data API/Realtime is
needed by this backend. Runtime roles and their scoped permission follow-ups are supplied by20261129000100-20261129000300; missing roles
stop migration/bootstrap instead of falling back to the owner. See [runtime access plan](postgres/RUNTIME-ACCESS.md).
Do not run Supabase CLI migration commands against this separate Compose volume: this runner validates the exact original SQL in the compatible `statements` column,
while the CLI stack retains its own database and lifecycle.

Auth requires email confirmation, eight characters including a letter and digit, and 86400-second OTP
expiry. GoTrue permits plaintext hooks only on loopback, so nginx shares its network namespace and forwards
the loopback-only callback to the signature-verified private Next hook. Its dynamic Docker DNS avoids a
startup dependency cycle. Domain enforcement applies even to direct Auth signup. Mailpit captures
mail locally without relaying. Keep tokens, keys and passwords out of Git and test logs.
Local GoTrue issues HS256 tokens, and Kong and Next verify them with the generated
local secret. AKS uses the project's ES256 public JWKS.

The pinned mc source is built through the Go module registry because both public mc image pulls were denied.
Build `minio-init` sequentially before startup with the same Compose build command, then prune dangling images.

The pinned ClamAV image supplies its bundled signature database to a persistent volume. Freshclam is
disabled and no updates go over the network. Missing signatures prevent readiness. Bundled signatures
are for offline development acceptance only; freshness is a deployment gate, never a reason to skip scans.
Private MinIO buckets use separate API, file scanner and read-only content worker credentials. Only bootstrap receives root credentials.
API metadata probes require private ListBucket permission; this does not allow anonymous listing.
CORS uses exact local consumer origins at the MinIO server rather than unsupported per-bucket settings.

For a bounded acceptance run, pass `--short-upload-ttl` to `srs_flows.py`. It sets `uploads.url_seconds`
to 15 through the administrator API for the file cases and restores the previous value. The default is
600 seconds. Both paths wait for actual URL expiry before completing an upload.

Apply 20261206000100 before upgrading the API and workers. The settings outbox uses the existing NATS stream, Next caches settings in Redis, and the workers refresh their snapshots on changes. Keep AUTH_PROVIDER_OTP_MAX_SECONDS at least 86400 if the full admin verification range should be available. Kong keeps KONG_API_IP_CEILING as the independent ingress guard.

The smoke runner creates synthetic `example.test` accounts through real Auth, confirms email using
Mailpit, bootstraps one synthetic reviewer with an audit record, and submits a link resource through
Kong/NATS/scanning/review/search/notifications. It also uploads a synthetic PNG, waits for actual expiry,
checks ClamAV/hash results and signed clean preview/download, then tests audited file removal. It intentionally retains synthetic acceptance records.
No link is fetched by a worker. Repeat runs create distinct accounts/resources and preserve volumes.
Rate limits may make a repeat run wait for the next minute; the test never clears security counters.

The broader `srs_flows.py` suite exercises every public OpenAPI operation through Kong and fails if an
operation has no successful execution. It adds dynamic catalogue administration, all four missing-option
request types, support/batch correction, replacement and reasoned moderation, scoped/self/72h denials,
search/filter/alias refresh, reports/hiding/restoration, preferences/follows/inbox ownership, suspension
appeals and quota rollback. Real file cases cover all seven supported formats, first-50-page extraction,
spoofed signatures, EICAR and exact duplicates. It retains uniquely named synthetic fixtures and uses
only one audited admin bootstrap plus a synthetic timestamp fixture for the 72h boundary.
Content cases verify live policy changes, scoped queue scores, clean PDF publication, a hold for toxic
extracted text, and a hold for a synthetic PNG at a temporary image threshold. The administrator API
restores each temporary policy after the cases.
Expect at least ten minutes at the normal PUT TTL, plus genuine rate-limit waits and about three minutes
for the scanner-outage retry budget. That case restores ClamAV in `finally` and preserves its signatures.
The rejected-file probes verify physical ingress/checked object removal. Keep this separate
from `gateway.py`, which deliberately stops/restarts Redis to prove fail-closed behavior. No result from
these functional checks proves the separate production TLS, capacity or recovery requirements.

For a single API coverage run that includes both restricted-role SQL and live storage cases, run
`API_TEST_COVERAGE=true API_TEST_ROLE=nustverse_api npm run test:storage` from `frontend/`.

For a bounded rerun of explicit cross-school course sharing and immediate moderator authority changes,
use `python3 infra/tests/srs_flows.py --catalogue-sharing-only`. It creates fresh synthetic accounts and
catalogue records through the same Auth/HTTP helpers, and does not claim the full operation/file coverage.

Inspect health with `docker compose --env-file infra/.env.local -f infra/docker-compose.yml ps -a`.
`stop` preserves this stack and its data. Never use volume pruning or `down -v` on a working database.
Kubernetes manifests are future deployment references: install/review KEDA, provision process-specific
Secrets and dependency Services/labels, TLS/ingress, signing-key rotation and private storage before
any separately approved deployment. They are not a complete cloud deployment or performance proof.


The Auth confirmation template points to AUTH_CONFIRM_REDIRECT_URL with the documented token_hash/type
query values. The future client consumes those values and POSTs to /api/v1/auth/verify. This phase has no
client UI at that address. It avoids linking to an unimplemented provider GET route on the public gateway.
The template itself is served only to Auth over loopback in its private namespace.

After changing Kong credentials/templates, rerun kong-config and restart Kong to load the rendered file.
In AKS, Kong fetches the public JWKS during pod startup. Follow the
[AKS runbook](../docs/deploy/AZURE_AKS.md#3-prepare-supabase-and-gmail) for key rotation.
Local CORS includes both the future consumer3001
and the Swagger/API origin8000, using exact origins with no wildcard.

MinIO can remain healthy while rejecting writes below its disk watermark. The runtime preflight reserves
at least2.5GiB on this laptop; verify a real write with smoke.py. Remove only completed build caches/images
when needed. Never remove data volumes to make a capacity test pass.

Frontend handoff: public Swagger also serves at `http://127.0.0.1:8000/api/docs`, sharing the canonical
`/api/v1/docs` policy and rate bucket. After updating this phase on an existing stack, rebuild `next-api`,
run `docker compose --env-file infra/.env.local -f infra/docker-compose.yml run --rm kong-config`, then
recreate `next-api` and restart `kong` with the same Compose arguments. This reloads the alias route;
it does not require database resets. See [the API guide](../docs/api/API_GUIDE.md) for client flows.

## Domain school lock acceptance
After applying forward migrations with the local db-migrate service and rebuilding/recreating next-api, run `python3 infra/tests/domain_lock.py`. It exercises real local Auth confirmation and the locked-profile/request/rejection/approval flow through Kong, including NULL domain mappings and private audited overrides. It creates and retains unique synthetic local accounts/catalogue records only; no hosted service is used. Source regressions run with `API_TEST_ROLE=nustverse_api bash scripts/test-api-core.sh` on Node 24.

## Auth email acceptance

Apply forward migrations with the local migration job and recreate GoTrue and its proxy from
the current Compose configuration. Rebuild Next and reload the generated Kong config, then run
`python3 infra/tests/auth_flows.py`. The script uses local Mailpit and tests resend, password reset,
session revocation, both email confirmations and reauthentication. It leaves synthetic records
and honors the current `rate.auth` limit.

## Content checks

For an existing local configuration, run `python3 infra/init-local.py --add-content-check` to fill the new environment entries. Build the updated file worker, content worker and Next API before rollout. Stop the file worker during the migration, rerun `db-migrate` and `minio-init` with the new credentials, then recreate the workers and API. The content check gate requires migration `20261206000200`.

The offline Docker image downloads pinned model packages only during construction. Compose defaults to `CONTENT_CHECK_PROVIDER=local` and has no runtime egress. An Azure-enabled deployment needs explicit outbound HTTPS connectivity, `CONTENT_CHECK_PROVIDER=azure`, `AZURE_CONTENT_SAFETY_ENDPOINT` and `AZURE_CONTENT_SAFETY_KEY`. That provider transmits checked text and rendered images to the configured endpoint. Release access and threshold calibration should use the same provider as the intended deployment.

Probe the content worker inside Docker at `/healthz`, `/readyz` or `/metrics` on port 8080. Readiness tracks PostgreSQL and JetStream. Checked-object failures consume the retry budget. The phase’s offline tests run using the service Dockerfile’s `test` target.
