# `infra/docker/service.Dockerfile`

## Build and runtime
services/ context; ARG SERVICE allowlist file-check-worker|notification-worker, reject any other value.
Builder golang1.24 alpine pinned patch, copies pkg and selected worker go.mod/go.sum first; GOWORK=off
CGO_ENABLED=0 go mod download then go build -trimpath -ldflags "-s -w -X main.version=$VERSION"
-o /out/worker ./$SERVICE/cmd/worker from module-relative workdir (cd selected module then ./cmd/worker).
Use correct WORKDIR /src/<SERVICE>, sibling /src/pkg satisfies replace ../pkg. No workspace-root build.
Runner alpine pinned slim with CA certificates/tzdata (Asia/Karachi); nonroot UID10001, binary only,
read-only root and /tmp tmpfs. Expose8080 internal probes/metrics only, no Kong routes or host binding.
Implement worker binary --healthcheck mode to GET local /healthz and exit0/1 without starting consumers;
HEALTHCHECK uses that mode (no curl in runner). Entrypoint /app/worker; timeout/drain30s.
Tests sequential per module build/vet/test+coverage before image; inspect no shell/scan tool dependencies
beyond selected Alpine runner needs. No LibreOffice/OCR/ClamAV embedded binary. docker image prune -f after.
