# `services/go.work`

Go 1.24 workspace. Each directory has one module; workers use the directories containing their go.mod blueprint.

```go
go 1.24

use (
    ./pkg
    ./identity-catalogue
    ./resource
    ./moderation-search
    ./file-check-worker
    ./notification-worker
)
```

All modules use `github.com/nustverse/nustverse/services/<directory>`.
Each service requires `github.com/nustverse/nustverse/services/pkg v0.0.0` and
`replace github.com/nustverse/nustverse/services/pkg => ../pkg`.
HTTP entrypoints are `./cmd/server`, workers are `./cmd/worker`.
HTTP ports: identity-catalogue 8081, resource 8082, moderation-search 8083.
Worker probes use HEALTH_ADDR=:8080; workers have no public API routes.

Docker builds use GOWORK=off with the services/ build context and Go 1.24.
From services/, Go workspace commands must list module patterns explicitly; bare
`go test ./...` at the workspace root does not include every member module.
After implementation, run `go build ./... && go vet ./... && go test ./...`
inside each of the six modules, one heavy job at a time. Also verify standalone
builds with GOWORK=off. No Go files or module manifests exist in this blueprint phase.
