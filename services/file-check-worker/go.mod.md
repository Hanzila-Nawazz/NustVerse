# `services/file-check-worker/go.mod`

## Module contract
Go 1.24, module-local go.sum generated and committed with implementation; existing pinned dependencies
below are blueprint baselines, dependency security upgrades reviewed before production builds.

```go
module github.com/nustverse/nustverse/services/file-check-worker

go 1.24

require (
 github.com/google/uuid v1.6.0
 github.com/jackc/pgx/v5 v5.7.2
 github.com/ledongthuc/pdf v0.0.0-20240201131950-da5b75280b06
 github.com/nustverse/nustverse/services/pkg v0.0.0
 golang.org/x/sync v0.12.0
)
replace github.com/nustverse/nustverse/services/pkg => ../pkg
```

No Chi/JWT/Redis/Azure dependencies. Docker context services/, GOWORK=off. Run per module
`go build ./... && go vet ./... && go test ./...`, then coverage >=60% for each worker separately;
pkg also included in CI coverage inspection. No executable go.mod exists during docs-only phase.
