# `infra/k8s/keda-and-hpa.yml`

## Future deployment blueprint, local phase only
No apply/deploy authorized. One Next API Deployment+Service port3000 behind Kong, HPA CPU70%
min1 max3 with explicit resources. No UI/old Go HTTP Deployments. Two worker Deployments port8080 probes
/healthz /readyz /metrics, KEDA JetStream consumer lag on NUSTVERSE_EVENTS durables file-check-worker
and notification-worker; minReplicaCount1 both (recovery scheduler/outbox must run), max2 local capacity
reference/max4 reviewed cloud. Concurrency1 initial. Internal network policy blocks worker ingress except
probes/scraper, Next only gateway/private Auth hook. Restrict backend service egress to DB/Auth/Redis/NATS/
MinIO, worker-specific dependencies; SMTP local Mailpit for test. Secrets env through secret refs only.
Private MinIO current architecture, no Azure Blob deployment in this phase. CPU/memory requests and
polling/cooldown values explicit before implementation, avoid unbounded replicas/connections.
Tests offline manifest validation and consumer/subject/port parity; no remote kubectl/cloud operations.
