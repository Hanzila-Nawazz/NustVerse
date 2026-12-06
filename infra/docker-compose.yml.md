# `infra/docker-compose.yml`

## Topology and service contracts
Local Docker only. Compose project nustverse-app uses a separate PostgreSQL17.12 volume and the official
Supabase GoTrue image, without Studio/Data API/Realtime to fit the laptop. Do not start the CLI stack as
part of this Compose run or connect to a hosted DSN. Existing CLI volumes are untouched. The private Auth
proxy strips /auth/v1; the one-shot runner applies immutable migrations and validates checksums atomically.
Validate local addresses with preflight.py before startup. Explicit --env-file .env.local for Compose
interpolation, then service-specific environment allowlists; never give every service all secrets via env_file.

| Service | Image/build context | Internal ports | Host bindings | Startup / memory |
| --- | --- | --- | --- | --- |
| next-api | root context, infra/docker/frontend.Dockerfile | 3000 | none | health /api/v1/healthz, limit768MiB |
| kong-config | Python3 alpine, render.py | none | none | one-shot render, shared config volume mode0600 |
| kong | Kong3.9 compatible pinned image | 8000 proxy | 127.0.0.1:8000:8000 | DB-less, admin disabled, limit384MiB |
| redis | Redis7 alpine pinned image | 6379 | none | auth, bounded128MiB, limit192MiB |
| nats | NATS2.10 alpine pinned image | 4222/8222 | none | JetStream file storage, limit256MiB |
| minio | approved pinned MinIO image | 9000 | 127.0.0.1:9000:9000 | private volumes, limit384MiB |
| minio-init | matching pinned mc image | none | none | one-shot private buckets/CORS/policy |
| clamav | pinned ClamAV release image | 3310 | none | signatures from local cached volume, limit2GiB |
| mailpit | pinned Mailpit image | 1025/8025 | 127.0.0.1:8025:8025 | local capture, no relay, limit96MiB |
| file-check-worker | services context, service.Dockerfile SERVICE=file-check-worker | 8080 | none | WORKER_CONCURRENCY=1, limit384MiB |
| notification-worker | services context, service.Dockerfile SERVICE=notification-worker | 8080 | none | WORKER_CONCURRENCY=1, limit192MiB |

Compose GoTrue, Next and Kong use the same locally generated HS256 secret. The
renderer runs with networking disabled. Hosted keys are configured by the AKS overlay.

No old HTTP Go services. Kong routes only to http://next-api:3000. Private network connects API/workers to
Redis/NATS/MinIO/ClamAV, separate publishing network for Kong/MinIO/Mailpit. Next stays private. Only Next and notification receive
DB/Auth domain credentials they need; scanner receives scan DB/storage credentials, no Auth keys/SMTP.
Pass NEXT_DATABASE_URL as Next DATABASE_URL, FILE_CHECK_DATABASE_URL to scanner DATABASE_URL,
NOTIFICATION_DATABASE_URL to notification DATABASE_URL. Runtime roles are supplied by forward migration20261129000100 for this phase; fail closed if absent. Local DSN credentials are generated in ignored mode0600 env, never defaulting to database owner.
Only the setup/migration job gets bootstrap credentials. No runtime service gets owner credentials.
Supabase Auth hook targets private reachable Next /api/v1/auth/hooks/before-user-created; use an explicitly
attached local Docker network, never expose Next host port merely to reach it. Public Kong blocks hook.

Define healthchecks: Next Node fetch /api/v1/healthz, worker self-probe binary flag, Redis PING, NATS healthz,
MinIO live, ClamAV zPING, Mailpit HTTP; no missing curl/wget in slim images. service_healthy dependencies and
service_completed_successfully for init/render; restarts unless-stopped except jobs. API imports do not
connect at build. NATS outage after durable submission does not lose events; readiness can become unready.
No runtime service calls outside local Docker except explicitly approved future deployment. Disable ClamAV
freshclam network in this phase; provide cached signatures and fail ready if absent. Never bypass scanning.

Named volumes: private MinIO data, JetStream data, Redis persistence, ClamAV signatures, rendered Kong config.
NATS storage cap256MiB/memory64MiB; Redis maxmemory128MiB policy noeviction for counters; bounded json-file
logs max-size10m/max-file2. Read-only rootfs for API/workers, tmpfs /tmp with scanner max256MiB. No mounts of
real student data. Document free-space check before pulls/builds; ~5GB free means build one image at a time,
use cached base layers, stop if insufficient. Run docker image prune -f after builds, never prune volumes.
Verification when implemented: docker compose config (redacted locally), local probes, gateway JWT/error/
rate/CORS matrix, direct Next inaccessible publicly, every ENDPOINTS route reaches Next, no UI/Go API route.

## Local topology implementation
PostgreSQL/Auth/auth-proxy/db-migrate are private Compose services. The backend network is internal (no API/worker/Auth internet egress); the publishing network permits
Docker loopback bindings for Kong8000, MinIO9000 and Mailpit8025. ClamAV signatures come from the pinned
registry image into a persistent volume; disable freshclam and fail closed on missing signatures.
The Auth service starts before Next, but its signup hook runs only after Next is reachable.
Runtime roles are versioned in the forward migration; bootstrap only sets their env passwords. See postgres/RUNTIME-ACCESS.md.

GoTrue requires HTTP callbacks on loopback. The private nginx sidecar shares its network namespace,
forwards only the localhost callback to Next and strips /auth/v1 for internal Auth clients.
Pinned mc source is built through the Go registry because upstream mc container pulls were denied.

The source-built mc init job uses384MiB with GOMEMLIMIT192MiB/GOMAXPROCS2;128MiB caused a real OOM.
Auth confirmation mail targets the configured future consumer with token_hash/type, not a dead public
GoTrue GET path; its template is delivered to Auth only by the loopback sidecar.

## Runtime settings

The gateway receives KONG_API_IP_CEILING and Auth receives AUTH_PROVIDER_OTP_MAX_SECONDS. Runtime upload, scanner and digest policies come from PostgreSQL after migration 20261206000100.

## Content checks

Run content-check-worker on the private network using the worker Dockerfile. Wait for migrate, MinIO bootstrap and NATS. Use the dedicated PostgreSQL function-only account and clean-bucket read-only MinIO account. Do not publish worker ports.

Local GoTrue uses secure double-confirmation email changes, secure password changes, and loopback templates for confirmation, recovery, email change, and reauthentication.
