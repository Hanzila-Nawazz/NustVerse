# `infra/k8s/keda-and-hpa.yml`

## Purpose
Kubernetes/AKS autoscaling, disruption-budget, and workload-resilience manifest bundle for NustVerse's production deployment in AKS UAE North (`PROJECT_CONTEXT.md`, `PER1`, `PER3`, `CHK5`, `NOTF6`, `REL1`). Defines `autoscaling/v2` `HorizontalPodAutoscaler` and `policy/v1` `PodDisruptionBudget` manifests for the stateless HTTP tier (`frontend`, `identity-catalogue`, `resource`, `moderation-search`), alongside KEDA (`keda.sh/v1alpha1`) `ScaledObject` triggers backed by NATS JetStream consumer lag for `worker-file-check` and `worker-notification`.

## Imports
- `autoscaling/v2` (`HorizontalPodAutoscaler`) — standard Kubernetes metrics-server CPU/memory scaling.
- `policy/v1` (`PodDisruptionBudget`) — maintains minimum replica availability during AKS node upgrades and drains (`REL1`).
- `keda.sh/v1alpha1` (`ScaledObject`) — KEDA v2.14+ installed in AKS with the built-in `nats-jetstream` scaler.
- `apps/v1` (`Deployment` targets in namespace `nustverse`) running container images built by `infra/docker/service.Dockerfile` and `infra/docker/frontend.Dockerfile`.
- Polls NATS JetStream HTTP monitoring (`nats.nustverse.svc.cluster.local:8222/jsz`) configured in `infra/nats/jetstream.conf`.

## Exports
Concrete multi-document Kubernetes YAML bundle in namespace `nustverse`:

```yaml
# 1. HTTP Tier HorizontalPodAutoscalers (autoscaling/v2)
#    Targets: Deployment/{frontend, identity-catalogue, resource, moderation-search}
#    - frontend:           minReplicas: 2, maxReplicas: 6, CPU 70%, Memory 80%
#    - identity-catalogue: minReplicas: 2, maxReplicas: 6, CPU 70%, Memory 80%
#    - resource:           minReplicas: 2, maxReplicas: 6, CPU 70%, Memory 80%
#    - moderation-search:  minReplicas: 2, maxReplicas: 8, CPU 65%, Memory 80%
#    Stabilization behavior:
#      scaleUp:   stabilizationWindowSeconds: 15,  policies: [{ type: Percent, value: 100, periodSeconds: 30 }]
#      scaleDown: stabilizationWindowSeconds: 300, policies: [{ type: Pods, value: 1, periodSeconds: 60 }]
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: moderation-search-hpa
  namespace: nustverse
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: moderation-search
  minReplicas: 2
  maxReplicas: 8
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 65
    - type: Resource
      resource:
        name: memory
        target:
          type: Utilization
          averageUtilization: 80
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 15
      policies:
        - type: Percent
          value: 100
          periodSeconds: 30
    scaleDown:
      stabilizationWindowSeconds: 300
      policies:
        - type: Pods
          value: 1
          periodSeconds: 60
# (Identical HPA structure for frontend-hpa, identity-catalogue-hpa, resource-hpa with minReplicas: 2, maxReplicas: 6, CPU 70%, Memory 80%.)
---
# 2. HTTP Tier PodDisruptionBudgets (policy/v1)
#    - frontend-pdb, identity-catalogue-pdb, resource-pdb, moderation-search-pdb
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: moderation-search-pdb
  namespace: nustverse
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: moderation-search
# (Identical PDBs for app.kubernetes.io/name: frontend, identity-catalogue, resource.)
---
# 3. Worker KEDA ScaledObjects (keda.sh/v1alpha1)
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: worker-file-check-scaler
  namespace: nustverse
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: worker-file-check
  pollingInterval: 10
  cooldownPeriod: 120
  minReplicaCount: 1
  maxReplicaCount: 6
  advanced:
    horizontalPodAutoscalerConfig:
      behavior:
        scaleUp:
          stabilizationWindowSeconds: 0
        scaleDown:
          stabilizationWindowSeconds: 120
  triggers:
    - type: nats-jetstream
      metadata:
        natsServerMonitoringEndpoint: "nats.nustverse.svc.cluster.local:8222"
        account: "$G"
        stream: "NUSTVERSE_EVENTS"
        consumer: "worker-file-check"
        lagThreshold: "5"
        activationLagThreshold: "0"
---
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: worker-notification-scaler
  namespace: nustverse
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: worker-notification
  pollingInterval: 15
  cooldownPeriod: 120
  minReplicaCount: 1
  maxReplicaCount: 4
  advanced:
    horizontalPodAutoscalerConfig:
      behavior:
        scaleUp:
          stabilizationWindowSeconds: 10
        scaleDown:
          stabilizationWindowSeconds: 180
  triggers:
    - type: nats-jetstream
      metadata:
        natsServerMonitoringEndpoint: "nats.nustverse.svc.cluster.local:8222"
        account: "$G"
        stream: "NUSTVERSE_EVENTS"
        consumer: "worker-notification"
        lagThreshold: "20"
        activationLagThreshold: "0"
```

## Connections to Other Files
- Scales container images built by `infra/docker/service.Dockerfile` (5 Go workloads) and `infra/docker/frontend.Dockerfile` (`frontend`).
- KEDA `stream`, `consumer`, and monitoring endpoint match `infra/nats/jetstream.conf` and `services/pkg/events/nats.go`:
  - `NUSTVERSE_EVENTS` / `worker-file-check` -> `services/worker-file-check/internal/consumer/job_runner.go`
  - `NUSTVERSE_EVENTS` / `worker-notification` -> `services/worker-notification/internal/consumer/event_handler.go`
- Pod liveness/readiness probes and graceful shutdown drain behavior match:
  - `services/pkg/telemetry/health.go` (`/healthz` liveness, `/readyz` readiness + `503 draining`)
  - `services/identity-catalogue/cmd/server/main.go` (`:8081`), `services/resource/cmd/server/main.go` (`:8082`), `services/moderation-search/cmd/server/main.go` (`:8083`)
  - `services/worker-file-check/cmd/worker/main.go` (`:8080`, `SHUTDOWN_TIMEOUT=30s`), `services/worker-notification/cmd/worker/main.go` (`:8080`, `SHUTDOWN_TIMEOUT=15s`)
  - `frontend/next.config.ts` / `infra/docker/frontend.Dockerfile` (`GET /` on `:3000`).
- HTTP pods sit behind Kong (`infra/kong/kong.yml`), backed by Azure Cache for Redis (`services/pkg/middleware/ratelimit.go`), Supabase PostgreSQL (`services/pkg/db/postgres.go`), and Azure Blob Storage (`services/pkg/storage/azureblob.go`).

## Endpoints / Logic Owned
- **HTTP Tier HPA & PDB (`PER1`, `PER3`, `REL1`)**:
  - `minReplicas: 2` across `frontend`, `identity-catalogue`, `resource`, and `moderation-search` plus `PodDisruptionBudget` (`minAvailable: 1`) prevents single-pod outages during rolling updates or AKS node maintenance (`99%` availability target).
  - `moderation-search` uses an aggressive CPU threshold (`65%`) and higher `maxReplicas: 8` to preserve `p95 <= 1.5s` search latency (`PER1`) under `200` concurrent users (`PER3`).
  - `scaleUp.stabilizationWindowSeconds: 15` and `scaleDown.stabilizationWindowSeconds: 300` prevent replica flapping after brief bursts.
- **JetStream Worker KEDA Scaling (`CHK5`, `NOTF6`)**:
  - `worker-file-check-scaler` polls every `10s` and scales out rapidly at `lagThreshold: "5"` (`num_pending` on `worker-file-check`) so `25 MiB` file checks complete within the `<= 2 min` SLO (`CHK5`).
  - `worker-notification-scaler` polls every `15s` at `lagThreshold: "20"` for status-change notification bursts (`NOTF6`).
  - **Minimum 1 Replica Invariant**: Both `ScaledObject` specs enforce `minReplicaCount: 1` (never `0`) because `worker-file-check` runs the stale-lease DB sweeper (`FILE_CHECK_SWEEP_INTERVAL=30s`) and `OutboxRelay`, while `worker-notification` runs `DigestScheduler` (`EMAIL_SWEEP_INTERVAL=30s` + daily `09:00 Asia/Karachi` moderator digest).
- **Pod Probe, SecurityContext & Drain Alignment (on target `Deployment` specs)**:
  - Go services/workers: `livenessProbe.httpGet` `/healthz`, `readinessProbe.httpGet` `/readyz` (`8081`/`8082`/`8083`/`8080`); `securityContext`: `runAsNonRoot: true`, `runAsUser: 10001`, `allowPrivilegeEscalation: false`, `readOnlyRootFilesystem: true` (with a bounded `/tmp` `emptyDir` volume on `worker-file-check` for `nv-chk-*` temp scan files up to `25 MiB`).
  - `terminationGracePeriodSeconds`: `45` on `worker-file-check` (`SHUTDOWN_TIMEOUT=30s` + drain margin) and `30` on `worker-notification` (`SHUTDOWN_TIMEOUT=15s`) and HTTP pods (`15s`) so `SIGTERM` triggers `/readyz` `503 draining` before closing pools.
  - ClamAV (`CLAMAV_ADDR`): colocated `clamav` sidecar (`127.0.0.1:3310`, `2Gi` memory) per `worker-file-check` pod or internal `clamav.nustverse.svc.cluster.local:3310` Service.

## DB Tables & Columns Touched
- None directly; scaled pods access hosted Supabase PostgreSQL (`DATABASE_URL` Session Pooler with `sslmode=require`), Azure Cache for Redis, NATS JetStream (`/data/jetstream` PVC), and Azure Blob Storage.

## Error Handling
- If NATS monitoring (`:8222/jsz`) is temporarily unreachable, KEDA holds current replica counts (never dropping below `minReplicaCount: 1`) and emits a `ScaledObject` condition event.
- If Kubernetes `metrics-server` is temporarily unavailable, HPAs preserve current replica counts without evicting healthy pods.
- `PodDisruptionBudget` (`minAvailable: 1`) blocks voluntary AKS node drains that would leave zero healthy HTTP replicas.
- KEDA `ScaledObject` exclusively owns the generated HPA for `worker-file-check` and `worker-notification`; no manual `HorizontalPodAutoscaler` is defined for those two Deployments (avoiding HPA ownership conflicts).

## Config / Env Vars
- Target Deployments and cluster overlay inject via Kubernetes ConfigMaps / Secrets (`nustverse-secrets` / Azure Key Vault CSI):
  - `NATS_MONITORING_ENDPOINT`: `nats.nustverse.svc.cluster.local:8222` (overridden via Kustomize/Helm per environment).
  - `STORAGE_PROVIDER=azure_blob`, `DB_REQUIRE_TLS=true`, `REDIS_TLS=true`, `TRUST_PROXY=true` (`services/pkg/config/config.go`).
  - When NATS HTTP monitoring authentication is enabled in production, attach a KEDA `TriggerAuthentication` referencing a Kubernetes Secret rather than embedding credentials in `ScaledObject` metadata (`SEC8`).

## Test Notes
- **Manifest & CRD schema validation (CI)**:
  - `kubectl apply --dry-run=client -f infra/k8s/keda-and-hpa.yml` and `kubeconform` (with KEDA `ScaledObject` CRD schema) exit `0`, confirming all Deployment target names and PDB `matchLabels` align and no manual HPA duplicates KEDA-managed worker HPAs.
- **Staging load & failover verification**:
  - Throttle `worker-file-check`, publish 25 synthetic `nustverse.resource.check_requested` messages, and verify KEDA scales `worker-file-check` from `1` toward `maxReplicaCount: 6` within `30s`, drains `num_pending` to `0`, and scales back to `1` after `cooldownPeriod: 120s`.
  - Run `k6` at `200` concurrent users (`PER3`) against `moderation-search` `/api/v1/search` and verify HPA scales replicas while keeping `p95 <= 1.5s` (`PER1`).
  - Cordon and drain an AKS node during steady traffic and verify `PodDisruptionBudget` (`minAvailable: 1`) plus `/readyz` `503 draining` yield zero `502`/`503` client drops (`REL1`).
