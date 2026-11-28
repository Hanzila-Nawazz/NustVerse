# `infra/nats/nats.conf`

## Purpose
Primary NATS Server configuration enabling persistent JetStream storage, bounded payload/connection limits, and HTTP monitoring for NustVerse's asynchronous event backbone (`CHK1`, `NOTF6`, `REL3`, `PROJECT_CONTEXT.md`). Mounted by the `nats` container in local Docker Compose and mirrored in AKS Helm deployments.

**Architectural & Contradiction Reconciliation**:
- **Aligns with `infra/nats/jetstream.conf` (`infra/nats/jetstream.conf.md`), `services/pkg/events/nats.go`, `services/pkg/events/outbox.go`, and `infra/k8s/keda-and-hpa.yml`**:
  - Earlier thin drafts split NATS config across `infra/nats/nats.conf` (`store_dir: /data`, legacy streams `UPLOAD_EVENTS` / `NOTIFICATION_EVENTS` via deprecated `pkg/nats.EnsureStreams`, and push consumers) and `infra/nats/jetstream.conf` (`store_dir: /data/jetstream`, unified stream `NUSTVERSE_EVENTS`, durable pull consumers).
  - **Canonical resolution**: `infra/nats/nats.conf` and `infra/nats/jetstream.conf` MUST share identical JetStream settings (`store_dir: "/data/jetstream"`, `max_memory_store: 256MB`, `max_file_store: 2GB`, `listen: 0.0.0.0:4222`, `http: 0.0.0.0:8222`) — either keeping `jetstream.conf` as the canonical mounted file (with `nats.conf` identical or `include "jetstream.conf"`) or mounting `nats.conf` directly with the exact directives below so `infra/docker-compose.yml` never drifts.
  - **Stream & consumer corrections**:
    - Package path is **`services/pkg/events/nats.go`** (`Client.EnsureStream`, `Client.EnsurePullConsumer`) fed transactionally by **`services/pkg/events/outbox.go`** (`OutboxRelay` reading `public.event_outbox`), NOT `pkg/nats.EnsureStreams`.
    - Stream is **`NUSTVERSE_EVENTS`** on subjects **`nustverse.>`** (`LimitsPolicy`, `FileStorage`, `MaxAge: 7d`, `Duplicates: 2m` deduplicating `Nats-Msg-Id = event_outbox.id`), NOT `UPLOAD_EVENTS` / `NOTIFICATION_EVENTS` with `WorkQueuePolicy`.
    - Workers use **durable pull consumers** (`worker-file-check` and `worker-notification`) with `AckExplicitPolicy`, NOT push consumers, allowing horizontal KEDA replica scaling (`infra/k8s/keda-and-hpa.yml`).

## Imports / Base Software & Dependencies
- Container image: `nats:2.10-alpine` (in `infra/docker-compose.yml`; NATS Helm chart in AKS UAE North).
- Go client SDK: `github.com/nats-io/nats.go` and `github.com/nats-io/nats.go/jetstream` used in `services/pkg/events/nats.go`.

## Exports / Configuration Directives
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

# JetStream persistence (survives container/pod restarts; REL3)
jetstream {
  store_dir: "/data/jetstream"
  max_memory_store: 256MB
  max_file_store: 2GB
}

# Staging / Production AKS: enable TLS, token/user auth, and 3-node clustering:
# tls { cert_file: "/etc/nats/certs/tls.crt"; key_file: "/etc/nats/certs/tls.key" }
# authorization { token: "$NATS_AUTH_TOKEN" }
# cluster { name: "nustverse-js"; listen: 0.0.0.0:6222; routes: [...] }
```

## Connections to Other Files
- Mounted read-only into `nats:2.10-alpine` (`command: ["-c", "/etc/nats/nats.conf"]` or `/etc/nats/jetstream.conf`) in `infra/docker-compose.yml`, backed by persistent volume `nats-data` -> `/data/jetstream`.
- Mirrors `infra/nats/jetstream.conf` (`infra/nats/jetstream.conf.md`).
- Stream `NUSTVERSE_EVENTS` and durable pull consumers are provisioned idempotently at startup by `services/pkg/events/nats.go` (`EnsureStream`, `EnsurePullConsumer`):
  - **Publishers (`OutboxRelay` in `services/pkg/events/outbox.go`)**:
    - `services/resource/cmd/server/main.go` (relays `resource.check_requested` & `resource.status_changed`)
    - `services/moderation-search/cmd/server/main.go` (relays `resource.status_changed`)
    - `services/worker-file-check/cmd/worker/main.go` (relays `resource.status_changed` after checks finish).
  - **Consumers**:
    - `services/worker-file-check/internal/consumer/job_runner.go` (`worker-file-check` on `nustverse.resource.check_requested`)
    - `services/worker-notification/internal/consumer/event_handler.go` (`worker-notification` on `nustverse.resource.status_changed`).
- Monitoring port `:8222` is queried by Docker `healthcheck` (`infra/docker-compose.yml`) and KEDA `nats-jetstream` scalers (`infra/k8s/keda-and-hpa.yml`).

## Endpoints / Logic Owned
- **Ports Exposed (container-internal; bound to `127.0.0.1` on local host)**:
  - `4222/tcp`: NATS client protocol (`nats://nats:4222` inside Docker network / K8s ClusterIP).
  - `8222/tcp`: NATS HTTP monitoring server:
    - `GET /healthz`: returns `200 {"status":"ok"}` when NATS & JetStream are ready.
    - `GET /jsz?streams=true&consumers=true`: exposes stream byte/message counts and per-consumer `num_pending` / `num_ack_pending` lag read by KEDA.
- **JetStream Stream & Consumer Provisioning Contract (`services/pkg/events/nats.go`)**:
  - Stream `NUSTVERSE_EVENTS`:
    - Subjects: `["nustverse.>"]`
    - Retention: `LimitsPolicy`, Storage: `FileStorage` (`replicas: 1` local, `replicas: 3` AKS), `MaxAge: 7 * 24h`, `Duplicates: 2m`.
  - Durable Pull Consumer `worker-file-check`:
    - `FilterSubject: "nustverse.resource.check_requested"`, `AckPolicy: AckExplicit`, `AckWait: 3m` (supports `<= 2m` 25 MiB scan SLO `CHK5` with retry margin), `MaxDeliver: 5`, `MaxAckPending: 32`.
  - Durable Pull Consumer `worker-notification`:
    - `FilterSubject: "nustverse.resource.status_changed"`, `AckPolicy: AckExplicit`, `AckWait: 30s`, `MaxDeliver: 5`, `MaxAckPending: 64`.
- **Storage Sizing (`REL3`)**:
  - `max_file_store: 2GB` and `max_memory_store: 256MB` keep persistent stream logs bounded well inside the AKS `P2` disk allocation while retaining 7 days of event envelopes (`max_payload: 1MB`).

## DB Tables & Volumes Touched
- **Docker/K8s volume**: `/data/jetstream` (local `nats-data` volume; AKS Azure Managed Disk PVC).
- **PostgreSQL relationship**: Does not access PostgreSQL directly; pairs with `public.event_outbox` (`id`, `topic`, `entity_id`, `payload`, `created_at`, `delivered_at`) in `20261125000600_create_notifications.sql` so messages survive even if the broker is temporarily unavailable.

## Error Handling
- Invalid configuration directives cause `nats-server` to exit non-zero at container boot before accepting connections on `:4222`.
- Consumer pod crashes before `msg.Ack()` trigger automatic redelivery after `AckWait` (`3m` / `30s`) up to `MaxDeliver: 5`; poison JSON payloads call `msg.Term()` in `ConsumeLoop` to avoid blocking queues.
- Duplicate publishes from `OutboxRelay` retries carrying identical `Nats-Msg-Id = event_outbox.id` within `2m` are deduplicated by JetStream (`WithMsgID`).
- If `max_file_store` (`2GB`) reaches capacity, `DiscardOld` evicts oldest expired/acked messages while PostgreSQL `public.event_outbox` preserves the audit record.

## Config / Env Vars
- Client services connect via `NATS_URL` (`nats://nats:4222` in `infra/.env.example`), `NATS_STREAM_NAME` (`NUSTVERSE_EVENTS`), `NATS_SUBJECT_PREFIX` (`nustverse`), and `NATS_CONNECT_TIMEOUT` (`services/pkg/config/config.go`).
- Production AKS injects TLS certificates and `NATS_AUTH_TOKEN` (never committed in `nats.conf` or Git).

## Test Notes
- Syntax validation: `nats-server -t -c infra/nats/nats.conf` exits `0` with no warnings.
- Health & JetStream verification: `http://127.0.0.1:8222/healthz` returns `200 {"status":"ok"}` and `http://127.0.0.1:8222/jsz` confirms JetStream enabled with `store_dir: "/data/jetstream"`.
- Persistence test: publish an event to `NUSTVERSE_EVENTS`, restart the `nats` container, and verify `worker-file-check` or `worker-notification` consumes and acks the persisted message after restart.
