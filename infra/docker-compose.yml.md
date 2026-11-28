# `infra/docker-compose.yml`

## Purpose
Local development orchestration stack for NustVerse (`SRS.md`, `PROJECT_CONTEXT.md`, `DATABASE_PROGRESS.md`, `SEC4`, `SEC5`, `SEC8`, `REL1`, `REL3`). Starts all local infrastructure dependencies (Kong API Gateway, Redis, MinIO + one-shot `minio-init`, NATS JetStream, ClamAV, and optional Mailpit local SMTP inbox) alongside the three Go HTTP microservices (`identity-catalogue`, `resource`, `moderation-search`), the two Go background workers (`worker-file-check`, `worker-notification`), and the Next.js `frontend` — connecting to either local Supabase CLI (`127.0.0.1:54321-54323` via `host.docker.internal`) or a private hosted Supabase PostgreSQL pooler configured in `infra/.env.local`.

**Architectural & Contradiction Reconciliation**:
- **Fixes 6 contradictions from the earlier thin stub**:
  1. **Local Supabase CLI compatibility (`PROJECT_CONTEXT.md`, `DATABASE_PROGRESS.md`, `local-development.md`)**: Earlier stub stated *"PostgreSQL-less since we use hosted Supabase"*. Per `PROJECT_CONTEXT.md` and `DATABASE_PROGRESS.md`, local development runs against **local Supabase CLI (`supabase start`: PostgreSQL 17.12 on `54322`, Auth/GoTrue on `54321`, Studio on `54323`)** or a team-owned hosted Supabase project. To let containers reach local Supabase on the host without exposing non-loopback ports, all Go services include `extra_hosts: ["host.docker.internal:host-gateway"]` (e.g. `DATABASE_URL=postgresql://...@host.docker.internal:54322/postgres?sslmode=disable` locally vs hosted pooler `sslmode=require` in staging).
  2. **Canonical worker names & unified Dockerfiles (`blueprint/CHECKLIST.md`, `infra/docker/service.Dockerfile.md`)**: Aligns worker service names to **`worker-file-check`** and **`worker-notification`** (noting legacy `file-check-worker` / `notification-worker` directory aliases) and builds all 5 Go binaries via `infra/docker/service.Dockerfile` (`SERVICE=<name>`, `HEALTH_PORT=8080..8083`, `alpine:3.21` non-root `10001:10001`).
  3. **Adds `minio-init` completion gate, MinIO CORS & `STORAGE_*` env vars (`infra/minio/init.sh.md`, `storage.go.md`)**: Configures `MINIO_API_CORS_ALLOW_ORIGIN` on `minio` so direct browser `PUT` uploads succeed, binds `./minio/init.sh:/init.sh:ro` in `minio-init`, and wires `resource`, `moderation-search`, and `worker-file-check` with `depends_on: minio-init: condition: service_completed_successfully` and `STORAGE_PROVIDER=minio`, `STORAGE_ENDPOINT=minio:9000`, `STORAGE_PUBLIC_ENDPOINT=http://127.0.0.1:9000`.
  4. **Mounts `nats.conf` / `jetstream.conf` & `redis.conf` accurately (`infra/nats/nats.conf.md`, `infra/redis/redis.conf.md`)**: Mounts `./nats/nats.conf:/etc/nats/nats.conf:ro` with `nats-data:/data/jetstream` (not `/data`), `./redis/redis.conf:/usr/local/etc/redis/redis.conf:ro`, and `./kong/kong.yml:/kong/declarative/kong.yml:ro` (`KONG_DATABASE=off`).
  5. **Adds local `mailpit` SMTP inbox & worker security hardening (`notification-worker/Dockerfile.md`, `service.Dockerfile.md`)**: Provides an optional local `axllent/mailpit` container (or Supabase Inbucket) so notification emails never leave the machine in dev (`AGENTS.md`), and configures `worker-file-check` with `read_only: true` + `tmpfs: ["/tmp:size=256m,mode=1777"]` for bounded `<= 25 MiB` scan temp files.
  6. **Strict `127.0.0.1` loopback port binding (`DATABASE_PROGRESS.md`, `SEC8`)**: Every published host port explicitly binds `127.0.0.1:<port>:<port>` (including Kong `:8000` and `:8001` admin API, Redis `:6379`, MinIO `:9000`/`:9001`, NATS `:4222`/`:8222`, ClamAV `:3310`, services `:8081-8083`, and frontend `:3000`).

## Imports / Base Software & Dependencies
- **Compose specification**: Docker Compose v2 (`name: nustverse-dev`).
- **Infrastructure images**:
  - `kong:3.7-ubuntu` (DB-less declarative API Gateway)
  - `redis:7-alpine` (shared rate-limit state + short-TTL actor status cache)
  - `minio/minio:latest` + `minio/mc:latest` (S3-compatible private `quarantine` and `resources` buckets)
  - `nats:2.10-alpine` (JetStream `NUSTVERSE_EVENTS` broker)
  - `clamav/clamav-debian:latest` (`clamd` TCP scanner on `:3310`)
  - `axllent/mailpit:latest` (local SMTP test sink on `:1025` / UI `:8025`)
- **Application build templates**:
  - `infra/docker/service.Dockerfile` (Go `1.24` -> `alpine:3.21` non-root `10001:10001`)
  - `infra/docker/frontend.Dockerfile` / `frontend/Dockerfile` (`node:24-alpine` standalone Next.js 15)

## Exports (Services, Ports, Networks & Volumes)
```yaml
name: nustverse-dev

networks:
  nustverse-dev:
    driver: bridge

volumes:
  minio-data:
  nats-data:
  clamav-data:

services:
  redis:
    image: redis:7-alpine
    command: ["redis-server", "/usr/local/etc/redis/redis.conf"]
    volumes:
      - ./redis/redis.conf:/usr/local/etc/redis/redis.conf:ro
    ports:
      - "127.0.0.1:6379:6379"
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 3s
      retries: 5
    networks: [nustverse-dev]

  nats:
    image: nats:2.10-alpine
    command: ["-c", "/etc/nats/nats.conf"]
    volumes:
      - ./nats/nats.conf:/etc/nats/nats.conf:ro
      - nats-data:/data/jetstream
    ports:
      - "127.0.0.1:4222:4222"
      - "127.0.0.1:8222:8222"
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8222/healthz"]
      interval: 10s
      timeout: 3s
      retries: 5
    networks: [nustverse-dev]

  minio:
    image: minio/minio:latest
    command: ["server", "/data", "--console-address", ":9001"]
    env_file: ["./.env.local"]
    environment:
      MINIO_API_CORS_ALLOW_ORIGIN: "http://127.0.0.1:3000,http://localhost:3000"
    volumes:
      - minio-data:/data
    ports:
      - "127.0.0.1:9000:9000"
      - "127.0.0.1:9001:9001"
    healthcheck:
      test: ["CMD", "mc", "ready", "local"] # or curl/wget http://127.0.0.1:9000/minio/health/live
      interval: 10s
      timeout: 5s
      retries: 5
    networks: [nustverse-dev]

  minio-init:
    image: minio/mc:latest
    env_file: ["./.env.local"]
    environment:
      MINIO_ENDPOINT_URL: "http://minio:9000"
      STORAGE_QUARANTINE_BUCKET: "${STORAGE_QUARANTINE_BUCKET:-quarantine}"
      STORAGE_CLEAN_BUCKET: "${STORAGE_CLEAN_BUCKET:-resources}"
    volumes:
      - ./minio/init.sh:/init.sh:ro
    entrypoint: ["/bin/sh", "/init.sh"]
    depends_on:
      minio: { condition: service_healthy }
    restart: "no"
    networks: [nustverse-dev]

  clamav:
    image: clamav/clamav-debian:latest
    volumes:
      - clamav-data:/var/lib/clamav
    ports:
      - "127.0.0.1:3310:3310"
    healthcheck:
      test: ["CMD", "/usr/local/bin/clamdcheck.sh"]
      interval: 30s
      timeout: 10s
      start_period: 120s
      retries: 5
    networks: [nustverse-dev]

  mailpit:
    image: axllent/mailpit:latest
    ports:
      - "127.0.0.1:1025:1025"
      - "127.0.0.1:8025:8025"
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8025/livez"]
      interval: 15s
      timeout: 3s
      retries: 3
    networks: [nustverse-dev]

  identity-catalogue:
    build:
      context: ../services
      dockerfile: ../infra/docker/service.Dockerfile
      args: { SERVICE: identity-catalogue, HEALTH_PORT: "8081" }
    env_file: ["./.env.local"]
    environment:
      PORT: "8081"
      REDIS_ADDR: "redis:6379"
    ports: ["127.0.0.1:8081:8081"]
    extra_hosts: ["host.docker.internal:host-gateway"]
    depends_on:
      redis: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8081/readyz"]
      interval: 15s
      timeout: 3s
      start_period: 10s
      retries: 3
    networks: [nustverse-dev]

  resource:
    build:
      context: ../services
      dockerfile: ../infra/docker/service.Dockerfile
      args: { SERVICE: resource, HEALTH_PORT: "8082" }
    env_file: ["./.env.local"]
    environment:
      PORT: "8082"
      REDIS_ADDR: "redis:6379"
      NATS_URL: "nats://nats:4222"
      STORAGE_PROVIDER: "minio"
      STORAGE_ENDPOINT: "minio:9000"
      STORAGE_PUBLIC_ENDPOINT: "http://127.0.0.1:9000"
    ports: ["127.0.0.1:8082:8082"]
    extra_hosts: ["host.docker.internal:host-gateway"]
    depends_on:
      redis: { condition: service_healthy }
      nats: { condition: service_healthy }
      minio-init: { condition: service_completed_successfully }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8082/readyz"]
      interval: 15s
      timeout: 3s
      start_period: 10s
      retries: 3
    networks: [nustverse-dev]

  moderation-search:
    build:
      context: ../services
      dockerfile: ../infra/docker/service.Dockerfile
      args: { SERVICE: moderation-search, HEALTH_PORT: "8083" }
    env_file: ["./.env.local"]
    environment:
      PORT: "8083"
      REDIS_ADDR: "redis:6379"
      NATS_URL: "nats://nats:4222"
      STORAGE_PROVIDER: "minio"
      STORAGE_ENDPOINT: "minio:9000"
      STORAGE_PUBLIC_ENDPOINT: "http://127.0.0.1:9000"
    ports: ["127.0.0.1:8083:8083"]
    extra_hosts: ["host.docker.internal:host-gateway"]
    depends_on:
      redis: { condition: service_healthy }
      nats: { condition: service_healthy }
      minio-init: { condition: service_completed_successfully }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8083/readyz"]
      interval: 15s
      timeout: 3s
      start_period: 10s
      retries: 3
    networks: [nustverse-dev]

  worker-file-check:
    build:
      context: ../services
      dockerfile: ../infra/docker/service.Dockerfile
      args: { SERVICE: worker-file-check, HEALTH_PORT: "8080" }
    env_file: ["./.env.local"]
    environment:
      HEALTH_ADDR: ":8080"
      NATS_URL: "nats://nats:4222"
      CLAMAV_ADDR: "clamav:3310"
      STORAGE_PROVIDER: "minio"
      STORAGE_ENDPOINT: "minio:9000"
    extra_hosts: ["host.docker.internal:host-gateway"]
    read_only: true
    tmpfs: ["/tmp:size=256m,mode=1777"]
    security_opt: ["no-new-privileges:true"]
    depends_on:
      nats: { condition: service_healthy }
      minio-init: { condition: service_completed_successfully }
      clamav: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8080/readyz"]
      interval: 15s
      timeout: 3s
      start_period: 15s
      retries: 3
    networks: [nustverse-dev]

  worker-notification:
    build:
      context: ../services
      dockerfile: ../infra/docker/service.Dockerfile
      args: { SERVICE: worker-notification, HEALTH_PORT: "8080" }
    env_file: ["./.env.local"]
    environment:
      HEALTH_ADDR: ":8080"
      NATS_URL: "nats://nats:4222"
      SMTP_HOST: "mailpit"
      SMTP_PORT: "1025"
    extra_hosts: ["host.docker.internal:host-gateway"]
    depends_on:
      nats: { condition: service_healthy }
      mailpit: { condition: service_healthy }
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:8080/readyz"]
      interval: 15s
      timeout: 3s
      start_period: 10s
      retries: 3
    networks: [nustverse-dev]

  frontend:
    build:
      context: ../frontend
      dockerfile: Dockerfile
      args:
        NEXT_PUBLIC_API_URL: "${NEXT_PUBLIC_API_URL:-http://127.0.0.1:8000}"
        NEXT_PUBLIC_SUPABASE_URL: "${NEXT_PUBLIC_SUPABASE_URL:-http://127.0.0.1:54321}"
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "${NEXT_PUBLIC_SUPABASE_ANON_KEY}"
        NEXT_PUBLIC_STORAGE_ORIGIN: "${NEXT_PUBLIC_STORAGE_ORIGIN:-http://127.0.0.1:9000}"
        NEXT_PUBLIC_APP_ENV: "local"
    environment:
      INTERNAL_API_URL: "http://kong:8000"
    ports: ["127.0.0.1:3000:3000"]
    extra_hosts: ["host.docker.internal:host-gateway"]
    networks: [nustverse-dev]

  kong:
    image: kong:3.7-ubuntu
    env_file: ["./.env.local"]
    environment:
      KONG_DATABASE: "off"
      KONG_DECLARATIVE_CONFIG: "/kong/declarative/kong.yml"
      KONG_PROXY_LISTEN: "0.0.0.0:8000"
      KONG_ADMIN_LISTEN: "0.0.0.0:8001"
      KONG_PROXY_ACCESS_LOG: "/dev/stdout"
      KONG_PROXY_ERROR_LOG: "/dev/stderr"
    volumes:
      - ./kong/kong.yml:/kong/declarative/kong.yml:ro
    ports:
      - "127.0.0.1:8000:8000"
      - "127.0.0.1:8001:8001"
    depends_on:
      redis: { condition: service_healthy }
      identity-catalogue: { condition: service_healthy }
      resource: { condition: service_healthy }
      moderation-search: { condition: service_healthy }
      frontend: { condition: service_started }
    healthcheck:
      test: ["CMD", "kong", "health"]
      interval: 15s
      timeout: 5s
      retries: 5
    networks: [nustverse-dev]
```

## Connections to Other Files
- Sources environment variables from gitignored `infra/.env.local`, templated by `infra/.env.example`.
- Mounts configuration/init scripts from:
  - `infra/kong/kong.yml` (`infra/kong/plugins/jwt.yml`, `infra/kong/plugins/rate-limiting.yml`)
  - `infra/redis/redis.conf`
  - `infra/nats/nats.conf` (and `infra/nats/jetstream.conf`)
  - `infra/minio/init.sh`
- Builds container images using:
  - `infra/docker/service.Dockerfile` (or per-service `services/*/Dockerfile`)
  - `frontend/Dockerfile` (or `infra/docker/frontend.Dockerfile`).
- Local Supabase database & Auth (`supabase/config.jsonc`, `supabase/migrations/20261125000100`–`20261125001200`) runs outside Compose via `npm.cmd run supabase:start` (or hosted pooler URL).

## Endpoints / Logic Owned
- **Startup Dependency DAG**:
  - `redis`, `nats`, `minio`, `clamav`, `mailpit` start first; `minio-init` runs after `minio` passes healthcheck and creates private buckets.
  - Go services and workers wait for their exact infrastructure dependencies (`service_healthy` / `service_completed_successfully`).
  - `kong` starts only once `redis` and all three Go HTTP APIs pass `/readyz`.
- **Loopback Isolation**:
  - Host ports bind strictly to `127.0.0.1` (`8000` Kong proxy, `8001` Kong admin, `3000` frontend, `9000/9001` MinIO, `6379` Redis, `4222/8222` NATS, `3310` ClamAV, `1025/8025` Mailpit, `8081-8083` APIs).

## DB Tables & Volumes Touched
- **Docker volumes**: `minio-data` (`/data`), `nats-data` (`/data/jetstream`), `clamav-data` (`/var/lib/clamav`).
- **PostgreSQL**: Managed by Supabase (`supabase/migrations/*`), not inside this Compose file.

## Error Handling
- Missing `infra/.env.local` or invalid `kong.yml` / `nats.conf` / `redis.conf` causes Compose startup or `kong config parse` / healthcheck failure before traffic is routed.
- If `minio-init` fails (`STORAGE_QUARANTINE_BUCKET == STORAGE_CLEAN_BUCKET` or bad credentials), `resource`, `moderation-search`, and `worker-file-check` do not start.
- ClamAV uses `start_period: 120s` so initial signature DB load does not falsely mark `clamav` unhealthy on first boot.

## Config / Env Vars
- Loaded from `infra/.env.local` (see `infra/.env.example`):
  - `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_AUTH_HOOK_SECRET`
  - `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_STORAGE_ORIGIN`
  - `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_QUARANTINE_BUCKET`, `STORAGE_CLEAN_BUCKET`
  - `REDIS_PASSWORD`, `REDIS_DB`, `REDIS_KEY_PREFIX`, `RATE_LIMIT_RPM`
  - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_ADDR`

## Test Notes
- **Static syntax validation**:
  - `docker compose -f infra/docker-compose.yml --env-file infra/.env.example config -q` exits `0`.
- **Loopback security check**:
  - Verify every `ports:` entry in `docker compose ps` binds `127.0.0.1:<port>` (zero `0.0.0.0:<port>` bindings).
- **Smoke check**:
  - `docker compose up -d` brings all services to `healthy` (and `minio-init` to `Exited (0)`), and `http://127.0.0.1:8000/api/v1/auth/allowed-domains` returns `200 OK` through Kong.
