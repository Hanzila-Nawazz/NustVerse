# `services/file-check-worker/Dockerfile`

Use the same multistage instructions as infra/docker/service.Dockerfile.md, fixing
SERVICE=file-check-worker, HEALTH_PORT=8080, entrypoint package ./cmd/worker,
Go 1.24 builder and alpine:3.21 runtime. Build context is services/, not this folder.
Copy shared pkg manifests/source and the canonical worker module; GOWORK=off and
CGO_ENABLED=0. Runtime contains only binary, CA roots, tzdata and BusyBox wget,
runs as 10001:10001 and probes http://127.0.0.1:8080/healthz.
ClamAV is a separate container. PDF uses ledongthuc/pdf; OOXML uses archive/zip and
encoding/xml. No unioffice, LibreOffice, CGO or Debian runtime is required.
HEALTH_ADDR=:8080 serves /healthz and /readyz internally; no public worker routes.
Use read-only root filesystem plus bounded writable /tmp for scan scratch files.
KEDA consumes NUSTVERSE_EVENTS, durable file-check-worker, min 1/max 6 replicas so
the lease sweeper remains available. Local builds run one at a time followed by
`docker image prune -f`; never prune volumes. Tests after code exists: static build,
non-root execution and both health probes in disposable local containers.
