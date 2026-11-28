# `infra/nats/jetstream.conf`

## Purpose
Configures the NATS Server and JetStream persistence engine for NustVerse's asynchronous event backbone (`CHK1`, `NOTF6`, `REL3`, `PROJECT_CONTEXT.md`). Defines client/monitoring ports, bounded payload and connection limits, durable file-backed JetStream storage under `/data/jetstream`, heartbeat/write deadlines, and staging/production AKS TLS, authorization, and clustering hooks aligned with `services/pkg/events/nats.go` and KEDA JetStream autoscaling in `infra/k8s/keda-and-hpa.yml`.

**Architectural & Contradiction Reconciliation**:
- **Synchronized with `infra/nats/nats.conf` (`infra/nats/nats.conf.md`) and `infra/docker-compose.yml`**:
  - `infra/docker-compose.yml` mounts `./nats/nats.conf:/etc/nats/nats.conf:ro` with `nats-data:/data/jetstream` while referencing `infra/nats/jetstream.conf`. Both files MUST stay identical (or `nats.conf` uses `include "jetstream.conf"`) with `store_dir: "/data/jetstream"`, `max_memory_store: 256MB`, `max_file_store: 2GB`, `listen: 0.0.0.0:4222`, and `http: 0.0.0.0:8222`.
  - Corrects the Docker Compose network name reference from `nustverse_internal` to `nustverse-dev` (`infra/docker-compose.yml.md`).
- **Static server config vs programmatic stream/consumer provisioning (`services/pkg/events/nats.go`)**:
  - `jetstream.conf` configures the NATS broker process only; stream `NUSTVERSE_EVENTS` (`nustverse.>`, `LimitsPolicy`, `FileStorage`, `MaxAge: 7d`, `Duplicates: 2m`) and durable pull consumers (`worker-file-check`, `worker-notification`) are provisioned idempotently via `Client.EnsureStream` and `Client.EnsurePullConsumer` (NOT legacy `UPLOAD_EVENTS` / `NOTIFICATION_EVENTS` push streams).

## Imports / Base Software & Dependencies
- Container runtime: `nats:2.10-alpine` (`nats-server` `2.10+` in `infra/docker-compose.yml`; NATS Helm chart in AKS UAE North).
- Go client SDK: `github.com/nats-io/nats.go` and `github.com/nats-io/nats.go/jetstream` (`services/pkg/events/nats.go`).

## Exports (Configuration Directives)
```conf
server_name: "nustverse-nats"
listen: 0.0.0.0:4222
http: 0.0.0.0:8222

# Logging & connection guardrails
logtime: true
debug: false
trace: false
max_payload: 1MB
max_connections: 1024
write_deadline: "5s"
ping_interval: "20s"
ping_max: 3

# JetStream persistence (survives broker container/pod restarts; REL3)
jetstream {
  store_dir: "/data/jetstream"
  max_memory_store: 256MB
  max_file_store: 2GB
}

# Staging / Production AKS: enable TLS, token/user authorization, and 3-node JetStream clustering:
# tls { cert_file: "/etc/nats/certs/tls.crt"; key_file: "/etc/nats/certs/tls.key" }
# authorization { token: "$NATS_AUTH_TOKEN" }
# cluster { name: "nustverse-js"; listen: 0.0.0.0:6222; routes: [...] }
```

## Connections to Other Files
- Mirrors/included by `infra/nats/nats.conf` and mounted read-only into the `nats` service in `infra/docker-compose.yml` (`nats-data:/data/jetstream`).
- Stream `NUSTVERSE_EVENTS` and durable pull consumers are created/updated against this broker by `services/pkg/events/nats.go` (`EnsureStream`, `EnsurePullConsumer`):
  - **Publishers (`OutboxRelay` in `services/pkg/events/outbox.go`)**:
    - `services/resource/cmd/server/main.go` (`resource.check_requested`, `resource.status_changed`)
    - `services/moderation-search/cmd/server/main.go` (`resource.status_changed`)
    - `services/worker-file-check/cmd/worker/main.go` (`resource.status_changed`)
  - **Consumers**:
    - `services/worker-file-check/internal/consumer/job_runner.go` (durable consumer `worker-file-check` on `nustverse.resource.check_requested`)
    - `services/worker-notification/internal/consumer/event_handler.go` (durable consumer `worker-notification` on `nustverse.resource.status_changed`)
- HTTP monitoring port `:8222` (`/healthz`, `/jsz`) is polled by:
  - Docker Compose `healthcheck` (`wget -qO- http://127.0.0.1:8222/healthz`) in `infra/docker-compose.yml`
  - KEDA `nats-jetstream` triggers (`natsServerMonitoringEndpoint: "nats.nustverse.svc.cluster.local:8222"`, `account: "$G"`) in `infra/k8s/keda-and-hpa.yml`.

## Endpoints / Logic Owned
- **Client & Monitoring Ports (container-internal `0.0.0.0`; bound strictly to `127.0.0.1` on local Docker host)**:
  - `4222/tcp`: NATS client protocol (`nats://nats:4222` on Docker network `nustverse-dev` and AKS ClusterIP).
  - `8222/tcp`: NATS HTTP monitoring server:
    - `GET /healthz`: returns `200 {"status":"ok"}` when server and JetStream store are healthy.
    - `GET /jsz?streams=true&consumers=true`: exposes stream byte/message counts and per-durable-consumer `num_pending` + `num_ack_pending` metrics consumed by KEDA (`infra/k8s/keda-and-hpa.yml`).
- **JetStream Store Sizing & Guardrails (`REL3`)**:
  - `store_dir: "/data/jetstream"` maps to persistent volume `nats-data` locally and Azure Managed Disk PVC in AKS so queued envelopes survive restarts.
  - `max_memory_store: 256MB` and `max_file_store: 2GB` cap memory/disk consumption within AKS `P2` disk limits while retaining up to 7 days (`MaxAge` configured in `EnsureStream`) of JSON event envelopes (`max_payload: 1MB`).
  - `write_deadline: "5s"`, `ping_interval: "20s"`, `ping_max: 3`, and `max_connections: 1024` evict stalled clients cleanly without blocking fan-out.
- **Programmatic Stream & Durable Consumer Contract (`services/pkg/events/nats.go`)**:
  - Stream `NUSTVERSE_EVENTS`:
    - `Subjects`: `["nustverse.>"]`
    - `Retention`: `LimitsPolicy` (allows independent durable consumer groups without premature deletion)
    - `Storage`: `FileStorage` (`replicas: 1` locally, `replicas: 3` in production AKS cluster)
    - `MaxAge`: `7 * 24h`, `Duplicates`: `2m` (deduplicates `Nats-Msg-Id = event_outbox.id`)
  - Consumer `worker-file-check`:
    - `FilterSubject`: `"nustverse.resource.check_requested"`
    - `AckPolicy`: `AckExplicitPolicy`, `AckWait`: `3m` (`FILE_CHECK_ACK_WAIT`), `MaxDeliver`: `5` (`FILE_CHECK_MAX_DELIVER`), `MaxAckPending`: `32`
  - Consumer `worker-notification`:
    - `FilterSubject`: `"nustverse.resource.status_changed"`
    - `AckPolicy`: `AckExplicitPolicy`, `AckWait`: `30s` (`NOTIFICATION_ACK_WAIT`), `MaxDeliver`: `5` (`NOTIFICATION_MAX_DELIVER`), `MaxAckPending`: `32` (`Concurrency * 8`, or up to `64` at higher worker concurrency).

## DB Tables & Volumes Touched
- **Volumes**: Persists JetStream stream logs and consumer ack state under `/data/jetstream` (`nats-data` Docker volume / AKS PVC).
- **PostgreSQL relationship**: Does not access PostgreSQL directly; pairs with `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) in `supabase/migrations/20261125000600_create_notifications.sql` for transactional durability before broker publish.

## Error Handling
- Invalid configuration syntax fails fast on container boot (`nats-server` exits non-zero before binding `:4222`).
- If `max_file_store` (`2GB`) approaches capacity, JetStream's `DiscardOld` policy evicts oldest expired/acked envelopes while `public.event_outbox` retains durable historical records.
- If a worker pod terminates before calling `msg.Ack()`, `AckWait` (`3m` / `30s`) expires and JetStream redelivers up to `MaxDeliver: 5`; unparseable payloads call `msg.Term()` in `ConsumeLoop` to prevent poison-message loops.

## Config / Env Vars
- Broker clients read `NATS_URL` (`nats://nats:4222`), `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), and `NATS_CONNECT_TIMEOUT` (`5s`) via `services/pkg/config/config.go` (`infra/.env.example`).
- Production AKS injects TLS certs and `NATS_AUTH_TOKEN` via Kubernetes Secrets / Azure Key Vault CSI (never committed in `.conf` files).

## Test Notes
- Syntax validation: `nats-server -t -c infra/nats/jetstream.conf` exits `0` with zero warnings.
- Health & JetStream inspection: `GET http://127.0.0.1:8222/healthz` returns `200 {"status":"ok"}` and `GET http://127.0.0.1:8222/jsz?streams=true&consumers=true` confirms `store_dir: "/data/jetstream"`, stream `NUSTVERSE_EVENTS`, and durable consumers `worker-file-check` / `worker-notification`.
- Restart durability test: publish a synthetic message to `nustverse.resource.check_requested`, restart the `nats` container, and verify `worker-file-check` still receives and acks the persisted message.
