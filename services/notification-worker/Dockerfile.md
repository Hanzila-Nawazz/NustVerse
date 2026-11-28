# `services/notification-worker/Dockerfile`

Generate same stages as infra/docker/service.Dockerfile.md with SERVICE=notification-worker.
Build context services/, Go1.24 static worker ./cmd/worker, GOWORK=off plus ../pkg replace.
Slim nonroot Alpine with CA/tzdata; private HEALTH_ADDR=:8080 /healthz /readyz /metrics,
--healthcheck binary flag; no application HTTP API. Secrets runtime env only. Test standalone module
build/vet/test before sequential image build, then docker image prune -f; no volume pruning.
