# `services/go.work`

## Workspace contents
```go
go 1.24
use ./pkg
```
The final workspace contains only three modules. This shared-package phase lists only `./pkg`,
because the two worker manifests have not been implemented. Add `./file-check-worker` and
`./notification-worker` to `use` in their respective implementation phases. Listing a missing
module makes even shared-package Go commands fail. Every module path github.com/nustverse/nustverse/services/<directory>.
Workers cmd/worker; only internal probes/metrics on HEALTH_ADDR=:8080, no application HTTP handlers.
Identity/catalogue, resources, search/moderation HTTP implementations moved into Next API domain modules.
PostgreSQL search document triggers handle indexing; title similarity scoring is in scanner job. No extra
search/indexing microservice needed. Keep no empty Go service or alternate entrypoint blueprints.
After code exists run `go build ./... && go vet ./... && go test ./...` inside each module sequentially;
workspace-root ./... is insufficient. Standalone Docker builds GOWORK=off. Never run two heavy jobs locally.
