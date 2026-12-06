# `services/file-check-worker/internal/consumer/job_runner_test.go`

## Test scope
Implement all unit Test Notes in the sibling consumer blueprint and its scanner/extractor or SMTP/repository
contracts. Use injected boundaries and synthetic payloads; no remote network. Validate NATS redelivery,
malformed messages, cancellation, DB rollback/idempotency and terminal vs retry outcomes. Include local
integration mode separately with explicit network allowlist and disposable fixtures, never shared volumes.
Measure each worker independently with go test -coverprofile=coverage.out ./...; fail CI below 60%.

## Rejected pinned uploads

Reproduce a real Next upload with both `resource_id/file_id` and
`resource_id/revision_id/file_id` quarantine objects. Infection must remove both, preserve unrelated
objects, and record rejection. A failure deleting the original ingress key must schedule retry without
claiming successful rejection or deleting the pinned bytes needed by that retry.

Verify format restrictions, extraction disablement, the configured similarity threshold and title-flag switch, and a reduced attempt budget.
