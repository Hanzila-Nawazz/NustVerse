# `services/pkg/go.mod`

## Module contract
Go 1.24, module-local go.sum generated and committed with implementation; existing pinned dependencies
below are blueprint baselines, dependency security upgrades reviewed before production builds.

```go
module github.com/nustverse/nustverse/services/pkg

go 1.24

require (
 github.com/google/uuid v1.6.0
 github.com/jackc/pgx/v5 v5.7.2
 github.com/nats-io/nats.go v1.39.1
 github.com/minio/minio-go/v7 v7.0.83
)
```

No Chi/JWT/Redis/Azure dependencies. Docker context services/, GOWORK=off. Run per module
`go build ./... && go vet ./... && go test ./...`, then coverage >=60% for each worker separately;
pkg also included in CI coverage inspection. No executable go.mod exists during docs-only phase.
