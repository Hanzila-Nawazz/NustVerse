# `infra/docker-compose.yml`

## Topology and service contracts
Local Docker only. Compose project nustverse-app; reference already-running local Supabase CLI through
host.docker.internal:54321/54322 (extra_hosts host-gateway on Linux). Do not start a second database or
connect to a hosted DSN. Validate local addresses before startup. Explicit --env-file .env.local for Compose
interpolation, then service-specific environment allowlists; never give every service all secrets via env_file.

| Service | Image/build context | Internal ports | Host bindings | Startup / memory |
| --- | --- | --- | --- | --- |
| next-api | root context, infra/docker/frontend.Dockerfile | 3000 | none | health /api/v1/healthz, limit768MiB |
| kong-config | Python3 slim, render.py | none | none | one-shot render, shared config volume mode0600 |
| kong | Kong3.9 compatible pinned image | 8000 proxy | 127.0.0.1:8000:8000 | DB-less, admin disabled, limit384MiB |
| redis | Redis7 alpine pinned image | 6379 | none | auth, bounded128MiB, limit192MiB |
| nats | NATS2.10 alpine pinned image | 4222/8222 | none | JetStream file storage, limit256MiB |
| minio | approved pinned MinIO image | 9000 | 127.0.0.1:9000:9000 | private volumes, limit512MiB |
| minio-init | matching pinned mc image | none | none | one-shot private buckets/CORS/policy |
| clamav | pinned clamav-debian image | 3310 | none | signatures from local cached volume, limit2GiB |
| mailpit | pinned Mailpit image | 1025/8025 | 127.0.0.1:8025:8025 | local capture, no relay, limit128MiB |
| file-check-worker | services context, service.Dockerfile SERVICE=file-check-worker | 8080 | none | WORKER_CONCURRENCY=1, limit384MiB |
| notification-worker | services context, service.Dockerfile SERVICE=notification-worker | 8080 | none | WORKER_CONCURRENCY=1, limit192MiB |

No old HTTP Go services. Kong routes only to http://next-api:3000. Private network connects API/workers to
Redis/NATS/MinIO/ClamAV, separate gateway network for Kong-to-Next. Only Next and notification receive
DB/Auth domain credentials they need; scanner receives scan DB/storage credentials, no Auth keys/SMTP.
Pass NEXT_DATABASE_URL as Next DATABASE_URL, FILE_CHECK_DATABASE_URL to scanner DATABASE_URL,
NOTIFICATION_DATABASE_URL to notification DATABASE_URL. Runtime roles do not yet exist; fail closed until
approved grants. Local DSN credentials supplied by user in ignored env, never default to database owner.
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
