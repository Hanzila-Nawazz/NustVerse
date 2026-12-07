# Final architecture blueprint review

28 November 2026, docs/reconcile-blueprints. Owner-authorized docs re-plan and commit only; no push.

- [x] Close NestJS/Go HTTP architecture gate using owner's final Next API/Go NATS worker decision.
- [x] Record110 HTTP contracts with paths, methods, guards, request/response shapes, SRS IDs and Go jobs.
- [x] Create102 matching Next route-handler siblings and server domain/library/config/test blueprints.
- [x] Delete UI pages/layouts/components/styles/client hooks and stale reference mirrors.
- [x] Remove public Go HTTP service trees; retain file-check/notification workers plus shared pkg.
- [x] Move gateway upstreams to Next, keep local-only infrastructure and bounded laptop resources.
- [x] Preserve all 12 migrations and use exact schema/event/helper names.
- [x] Map MNT1-3 to modular code, OpenAPI/Swagger,>=60% per API/service coverage and CI lint/tests.
- [x] Record upload replay tradeoff, search-weight configurability gap, grants/Auth/JWT release gates.

Static validation is documentation evidence. Runtime build/test/coverage and deployment are not completed.
See [reconciliation](CONSISTENCY.md), [inventory](ENDPOINTS.md) and [database progress](../DATABASE_PROGRESS.md).
