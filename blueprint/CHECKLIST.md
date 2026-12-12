# NustVerse API-only blueprint checklist

Checked means the sibling Markdown contract exists, not that code/build/tests are complete.
Owner-approved architecture: Next HTTP API only, NATS background workers, no UI. The Python content worker was approved on 6 December 2026.
Sources: AGENTS.md, PROJECT_CONTEXT.md, README.md, DATABASE_PROGRESS.md, docs/requirements/SRS.md,
docs/database/*.md and the immutable supabase/migrations/*.sql history.
See [endpoint inventory](ENDPOINTS.md) and [reconciliation/gaps](CONSISTENCY.md).

Runtime identity access follows [the private Auth lookup migration](../supabase/migrations/20261206000400_add_runtime_auth_lookup.sql.md).

## Design review
- [x] 118 HTTP method contracts, 110 route-handler files, all paths /api/v1.
- [x] Go workspace only pkg + file-check-worker + notification-worker.
- [x] Kong -> next-api:3000, private worker health/metrics only.
- [x] SRS traceability, explicit wire DTOs, guards, errors, env vars, jobs and negative tests.
- [x] MNT1-3 mapped to modular API/workers, OpenAPI/Swagger,>=60% each coverage, CI lint/tests.
- [x] services/go.work

## Next API configuration
- [x] frontend/src/middleware.ts
- [x] frontend/Dockerfile
- [x] frontend/eslint.config.mjs
- [x] frontend/next-env.d.ts
- [x] frontend/next.config.ts
- [x] frontend/package-lock.json
- [x] frontend/package.json
- [x] frontend/tsconfig.json
- [x] frontend/vitest.config.ts

## Next HTTP route handlers
- [x] frontend/src/app/api/v1/admin/audit-logs/route.ts
- [x] frontend/src/app/api/v1/admin/campuses/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/campuses/route.ts
- [x] frontend/src/app/api/v1/admin/courses/[id]/aliases/[aliasId]/route.ts
- [x] frontend/src/app/api/v1/admin/courses/[id]/aliases/route.ts
- [x] frontend/src/app/api/v1/admin/courses/[id]/programmes/[programmeId]/route.ts
- [x] frontend/src/app/api/v1/admin/courses/[id]/programmes/route.ts
- [x] frontend/src/app/api/v1/admin/courses/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/courses/route.ts
- [x] frontend/src/app/api/v1/admin/domains/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/domains/route.ts
- [x] frontend/src/app/api/v1/admin/instructors/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/instructors/[id]/schools/[schoolId]/route.ts
- [x] frontend/src/app/api/v1/admin/instructors/[id]/schools/route.ts
- [x] frontend/src/app/api/v1/admin/instructors/route.ts
- [x] frontend/src/app/api/v1/admin/moderation/escalated/route.ts
- [x] frontend/src/app/api/v1/admin/no-result-queries/route.ts
- [x] frontend/src/app/api/v1/admin/offerings/merge/route.ts
- [x] frontend/src/app/api/v1/admin/offerings/route.ts
- [x] frontend/src/app/api/v1/admin/programmes/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/programmes/route.ts
- [x] frontend/src/app/api/v1/admin/resource-types/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/resource-types/route.ts
- [x] frontend/src/app/api/v1/admin/resources/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/resources/hidden/route.ts
- [x] frontend/src/app/api/v1/admin/schools/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/schools/route.ts
- [x] frontend/src/app/api/v1/admin/stats/route.ts
- [x] frontend/src/app/api/v1/admin/support-requests/[id]/review/route.ts
- [x] frontend/src/app/api/v1/admin/support-requests/route.ts
- [x] frontend/src/app/api/v1/admin/tags/[id]/route.ts
- [x] frontend/src/app/api/v1/admin/tags/route.ts
- [x] frontend/src/app/api/v1/admin/terms/route.ts
- [x] frontend/src/app/api/v1/admin/users/[id]/moderator-scopes/route.ts
- [x] frontend/src/app/api/v1/admin/users/[id]/roles/[role]/route.ts
- [x] frontend/src/app/api/v1/admin/users/[id]/roles/route.ts
- [x] frontend/src/app/api/v1/admin/users/[id]/suspend/route.ts
- [x] frontend/src/app/api/v1/admin/users/[id]/unsuspend/route.ts
- [x] frontend/src/app/api/v1/admin/users/route.ts
- [x] frontend/src/app/api/v1/admin/roles/route.ts
- [x] frontend/src/app/api/v1/admin/roles/[code]/route.ts
- [x] frontend/src/app/api/v1/admin/roles/[code]/users/route.ts
- [x] frontend/src/app/api/v1/auth/allowed-domains/route.ts
- [x] frontend/src/app/api/v1/auth/hooks/before-user-created/route.ts
- [x] frontend/src/app/api/v1/auth/login/route.ts
- [x] frontend/src/app/api/v1/auth/logout/route.ts
- [x] frontend/src/app/api/v1/auth/refresh/route.ts
- [x] frontend/src/app/api/v1/auth/register/route.ts
- [x] frontend/src/app/api/v1/auth/resend/route.ts
- [x] frontend/src/app/api/v1/auth/verify/route.ts
- [x] frontend/src/app/api/v1/auth/email-change/route.ts
- [x] frontend/src/app/api/v1/auth/password-reset/route.ts
- [x] frontend/src/app/api/v1/auth/reauthenticate/route.ts
- [x] frontend/src/app/api/v1/auth/password/route.ts
- [x] frontend/src/app/api/v1/catalogue/campuses/route.ts
- [x] frontend/src/app/api/v1/catalogue/courses/[id]/route.ts
- [x] frontend/src/app/api/v1/catalogue/courses/route.ts
- [x] frontend/src/app/api/v1/catalogue/instructors/route.ts
- [x] frontend/src/app/api/v1/catalogue/offerings/route.ts
- [x] frontend/src/app/api/v1/catalogue/programmes/route.ts
- [x] frontend/src/app/api/v1/catalogue/requests/[id]/review/route.ts
- [x] frontend/src/app/api/v1/catalogue/requests/queue/route.ts
- [x] frontend/src/app/api/v1/catalogue/requests/route.ts
- [x] frontend/src/app/api/v1/catalogue/resource-types/route.ts
- [x] frontend/src/app/api/v1/catalogue/schools/route.ts
- [x] frontend/src/app/api/v1/catalogue/tags/route.ts
- [x] frontend/src/app/api/v1/catalogue/terms/route.ts
- [x] frontend/src/app/api/v1/courses/[id]/follow/route.ts
- [x] frontend/src/app/api/v1/docs/route.ts
- [x] frontend/src/app/api/v1/healthz/route.ts
- [x] frontend/src/app/api/v1/me/batch/route.ts
- [x] frontend/src/app/api/v1/me/bookmarks/route.ts
- [x] frontend/src/app/api/v1/me/catalogue-requests/route.ts
- [x] frontend/src/app/api/v1/me/course-follows/route.ts
- [x] frontend/src/app/api/v1/me/notification-preferences/route.ts
- [x] frontend/src/app/api/v1/me/notifications/[id]/read/route.ts
- [x] frontend/src/app/api/v1/me/notifications/read-all/route.ts
- [x] frontend/src/app/api/v1/me/notifications/route.ts
- [x] frontend/src/app/api/v1/me/notifications/unread-count/route.ts
- [x] frontend/src/app/api/v1/me/profile/route.ts
- [x] frontend/src/app/api/v1/me/avatar/route.ts
- [x] frontend/src/app/api/v1/me/avatar/upload-url/route.ts
- [x] frontend/src/app/api/v1/me/resources/route.ts
- [x] frontend/src/app/api/v1/me/support-requests/route.ts
- [x] frontend/src/app/api/v1/me/upload-quota/route.ts
- [x] frontend/src/app/api/v1/moderation/queue/route.ts
- [x] frontend/src/app/api/v1/moderation/resources/[id]/files/[fileId]/preview-url/route.ts
- [x] frontend/src/app/api/v1/moderation/resources/[id]/history/route.ts
- [x] frontend/src/app/api/v1/moderation/resources/[id]/review/route.ts
- [x] frontend/src/app/api/v1/moderation/resources/[id]/route.ts
- [x] frontend/src/app/api/v1/openapi.json/route.ts
- [x] frontend/src/app/api/v1/readyz/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/bookmark/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/draft/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/files/[fileId]/download-url/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/helpful/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/manage/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/metadata/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/related/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/reports/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/revisions/[revisionId]/files/[fileId]/complete/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/revisions/[revisionId]/files/[fileId]/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/revisions/[revisionId]/upload-urls/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/revisions/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/route.ts
- [x] frontend/src/app/api/v1/resources/[id]/submit/route.ts
- [x] frontend/src/app/api/v1/resources/drafts/route.ts
- [x] frontend/src/app/api/v1/search/route.ts
- [x] frontend/src/app/api/v1/search/suggestions/route.ts
- [x] frontend/src/app/api/v1/users/[id]/resources/route.ts
- [x] frontend/src/app/api/v1/users/[id]/route.ts

## Next server libraries
- [x] frontend/src/lib/auth.ts
- [x] frontend/src/lib/config.ts
- [x] frontend/src/lib/contracts.ts
- [x] frontend/src/lib/db.ts
- [x] frontend/src/lib/domain/admin.ts
- [x] frontend/src/lib/domain/auth.ts
- [x] frontend/src/lib/domain/catalogue.ts
- [x] frontend/src/lib/domain/interactions.ts
- [x] frontend/src/lib/domain/moderation.ts
- [x] frontend/src/lib/domain/notifications.ts
- [x] frontend/src/lib/domain/operations.ts
- [x] frontend/src/lib/domain/profiles.ts
- [x] frontend/src/lib/domain/resources.ts
- [x] frontend/src/lib/domain/search.ts
- [x] frontend/src/lib/domain/support.ts
- [x] frontend/src/lib/endpoint-manifest.ts
- [x] frontend/src/lib/errors.ts
- [x] frontend/src/lib/http.ts
- [x] frontend/src/lib/minio.ts
- [x] frontend/src/lib/nats.ts
- [x] frontend/src/lib/openapi.ts
- [x] frontend/src/lib/pagination.ts
- [x] frontend/src/lib/redis.ts
- [x] frontend/src/lib/supabase.ts
- [x] frontend/src/lib/validation.ts

## Next API tests
- [x] frontend/tests/setup.ts
- [x] frontend/tests/auth.test.ts
- [x] frontend/tests/contracts.test.ts
- [x] frontend/tests/infrastructure.test.ts
- [x] frontend/tests/integration.test.ts
- [x] frontend/tests/routes.test.ts
- [x] frontend/tests/storage.test.ts
- [x] frontend/tests/workflow.test.ts

## Shared Go worker library
- [x] services/pkg/config/config.go
- [x] services/pkg/config/config_test.go
- [x] services/pkg/db/postgres.go
- [x] services/pkg/db/postgres_test.go
- [x] services/pkg/events/nats.go
- [x] services/pkg/events/nats_test.go
- [x] services/pkg/events/outbox.go
- [x] services/pkg/events/outbox_test.go
- [x] services/pkg/go.mod
- [x] services/pkg/middleware/logging.go
- [x] services/pkg/middleware/logging_test.go
- [x] services/pkg/storage/minio.go
- [x] services/pkg/storage/minio_test.go
- [x] services/pkg/storage/storage.go
- [x] services/pkg/storage/storage_test.go
- [x] services/pkg/telemetry/health.go
- [x] services/pkg/telemetry/health_test.go
- [x] services/pkg/telemetry/metrics.go
- [x] services/pkg/telemetry/metrics_test.go

## File-check worker
- [x] services/file-check-worker/Dockerfile
- [x] services/file-check-worker/cmd/worker/main.go
- [x] services/file-check-worker/cmd/worker/main_test.go
- [x] services/file-check-worker/go.mod
- [x] services/file-check-worker/internal/consumer/job_runner.go
- [x] services/file-check-worker/internal/consumer/job_runner_test.go
- [x] services/file-check-worker/internal/extractor/text.go
- [x] services/file-check-worker/internal/extractor/text_test.go
- [x] services/file-check-worker/internal/repository/check_repo.go
- [x] services/file-check-worker/internal/repository/check_repo_test.go
- [x] services/file-check-worker/internal/scanner/clamav.go
- [x] services/file-check-worker/internal/scanner/clamav_test.go
- [x] services/file-check-worker/internal/scanner/signature.go
- [x] services/file-check-worker/internal/scanner/signature_test.go

## Notification worker
- [x] services/notification-worker/Dockerfile
- [x] services/notification-worker/cmd/worker/main.go
- [x] services/notification-worker/cmd/worker/main_test.go
- [x] services/notification-worker/go.mod
- [x] services/notification-worker/internal/consumer/event_handler.go
- [x] services/notification-worker/internal/consumer/event_handler_test.go
- [x] services/notification-worker/internal/mailer/smtp.go
- [x] services/notification-worker/internal/mailer/smtp_test.go
- [x] services/notification-worker/internal/repository/delivery_repo.go
- [x] services/notification-worker/internal/repository/delivery_repo_test.go
- [x] services/notification-worker/internal/scheduler/digest.go
- [x] services/notification-worker/internal/scheduler/digest_test.go

## Infrastructure
- [x] infra/.env.example
- [x] infra/docker/frontend.Dockerfile
- [x] infra/docker/service.Dockerfile
- [x] infra/docker-compose.yml
- [x] infra/k8s/overlays/aks/keda-and-hpa.yml
- [x] infra/kong/kong.yml
- [x] infra/kong/plugins/jwt.yml
- [x] infra/kong/plugins/rate-limiting.yml
- [x] infra/kong/render.py
- [x] infra/minio/init.sh
- [x] infra/nats/nats.conf
- [x] infra/redis/redis.conf

## CI
- [x] .github/workflows/ci.yml

## Required implementation gates (not completed by this phase)
- [x] Implement API and each worker, generate lockfiles/checksums, keep sibling.md files.
- [x] Restricted runtime roles/grants in the explicitly permitted missing forward migrations; original history preserved.
- [x] Local real Auth hook/domain/password/24h configuration and HS256 Kong/Next checks.
- [x] ES256 project JWKS verification in Next and Kong, plus a documented Kong rotation procedure.
- [ ] Hosted key rotation rehearsal and deployment Auth/client integration.
- [x] Prove MinIO signed PUT finalization immutability/expiry and clean-only signing locally.
- [x] Configure search weights at query time through migration 20261206000100.
- [x] API npm lint/typecheck/test:coverage and npm run build, offline services during build.
- [x] Each Go module go build ./... && go vet ./... && go test ./..., sequentially.
- [x] Local lint/tests and >=60% coverage for Next API and each Go worker independently.
- [ ] Remote CI execution and teammate review of its results.
- [x] Local Kong functional flows/security and disposable SQL/NATS/storage concurrency verification.
- [ ] Representative full-stack performance and backup/restore verification.
- [ ] Reviewed PR before merge; no direct main push, no external deployment in this phase.

## Shared Go implementation checkpoint
- The earlier feat/shared-go-pkg phase implemented services/pkg and the initial pkg-only workspace.
- All shared-package sibling contracts remain; SDK/workspace/cancellation corrections are recorded there.
- The worker phase below implements both executables and expands the workspace. The API remains open.
  See services/pkg/README.md and DATABASE_PROGRESS.md for verification evidence.

## Go workers implementation checkpoint - 29 November 2026
- Both worker modules, all worker source/test siblings, Dockerfiles and three-module workspace are implemented.
- scripts/check-go-workers.sh enforces sequential build/vet/gofmt/tests, race detection and >=60% unit coverage per module.
- scripts/test-go-workers.sh replays all migrations on fresh disposable loopback databases and tests repository/NATS concurrency.
- Focused .github/workflows/go-workers.yml runs unit gates; manual local Docker integration is available.
- Next API, runtime grants and full-stack release gates above remain open. No migration or remote state changed.

## API core implementation evidence - 29 November 2026
- [x] Project setup, real npm lockfile, shared server libraries, strict phase contracts and 33 operations in 31 route handlers.
- [x] Auth, own/public profiles, published uploader history, own support requests, catalogue reads/requests and staged review.
- [x] OpenAPI for implemented operations, offline Swagger, JSON errors, request limits, CORS/method guards and sequential API CI.
- [x] Unit coverage thresholds, disposable full-migration PostgreSQL checks and standalone health/docs/gzip checks. See DATABASE_PROGRESS.md for results.
- [x] Remaining resource/admin/search/moderation/notification operations and corresponding domain methods. Retained sibling Markdown is the contract, not an executable stub.
- [x] Runtime grants and live local Auth/Kong/storage/worker acceptance.
- [ ] MinIO parser advisory resolution and full-stack performance/recovery.

The API features phase completes source/Edge/OpenAPI parity for all 110 operations and 102 route files.
See DATABASE_PROGRESS.md for actual local validation and the remaining release gates.

## API features verification checkpoint - 29 November 2026
- All 110 operations/102 route handlers implemented, including the remaining 77 feature operations.
- Unit-only and combined local PostgreSQL coverage exceed all >=60% thresholds; nineteen SQL workflows pass.
- Live disposable MinIO proves conditional finalization against an in-flight overwrite and expired replay.
- Production Next build/standalone smoke and all three sequential Go build/vet/test gates pass.
- Migrations unchanged; no hosted access, runtime grant approval, deployment, push or merge.
- Production Auth/Kong/IAM/quarantine lifecycle, search configurability and full-stack load/recovery remain open.


## Infrastructure implementation checkpoint - 29 November 2026
- Infra targets now have executable implementations; the Docker/Compose/runtime acceptance gate is tracked in DATABASE_PROGRESS.md.
- Eight offline tests cover credentials, local-only addresses, all110 gateway policies, Compose isolation and future autoscaler/secret/probe contracts.
- Disposable official Auth/PostgreSQL verifies all12 immutable migrations, atomic history/checksums, replay and closed application roles.
- Missing forward migration20261129000100 implements restricted runtime grants within the explicit phase scope.
- Fresh official Auth/PostgreSQL replays all13 migrations and verifies permission denials. Full stack acceptance remains in progress.


## Infrastructure final verification
All infra targets implemented, with15 immutable migration files and12 healthy local services/3 init jobs.
Real Auth/email and complete signed PNG lifecycle through Kong/NATS/ClamAV/review/download/removal pass.
Gateway rates, spoof protection, CORS/private routes, Redis failure/recovery and persistence pass.
API381 tests and all Go build/vet/test/race/integration gates pass above60% coverage; final API image builds.
Normal upload TTL is10m. No hosted access, volume pruning, Kubernetes apply, push or merge occurred.
See DATABASE_PROGRESS.md for exact evidence, the rotated local credential incident and remaining release gates.

## SRS integration verification - 29 November 2026

Full Kong suite: 612 checks, all 108 public operations succeed, both private operations blocked,
99 bearer denials and no missing operation. A further 106 HTTP checks verify explicit cross-school
sharing and immediate moderator scope changes. All seven file formats, bounded text extraction,
actual signed expiry, AV/hash/duplicates, physical rejection cleanup, four-attempt scanner failure and
recovery, quota rollback, decision mail, opt-out and real idempotent daily summaries pass.
Fixed ingress-object rejection cleanup and the unsupported same-school linking restriction; retained
and corrected sibling contracts. All migrations unchanged. API 381 tests plus the separate SDK case,
all Go build/vet/test/race/integration gates and both final slim image builds pass above 60% coverage.
See ../docs/testing/local-acceptance.md and DATABASE_PROGRESS.md for exact numbers and remaining gates.

## Frontend developer handoff - 29 November 2026
- [x] Generated and locally validated OpenAPI3.1 YAML for all110 canonical operations, with Swagger alias metadata.
- [x] /api/docs offline Swagger rewrite, middleware/method/CORS policy, Kong public docs rate policy and smoke checks.
- [x] Postman examples for every operation, session-token capture, private-server notes and direct signed binary PUT.
- [x] API guide with onboarding/upload/pagination/errors/rates and generated per-operation SRS traceability; root local startup guide.
- [x] Artifact drift/input validation in ordinary API tests; API build/lint/typecheck/coverage and sequential Go build/vet/test passed.
- Existing running Docker stack was not rebuilt/reconfigured in this docs phase; reload instructions are in infra/README.md.
- Production and performance/recovery gates above remain separate. Exact results are in DATABASE_PROGRESS.md.

## Domain school lock phase - 29 November 2026
- [x] Forward migration 20261129000400: verified-domain/profile school assertion, direct SQL/Auth/catalogue enforcement, typed school_change support and immutable audited overrides.
- [x] Existing Next profile/support/admin endpoints and strict DTO validation; safe mismatch/stale-domain errors, private onboarding constraints and updated OpenAPI/consumer guide.
- [x] Synthetic SQL and Vitest regressions, including restricted runtime grants, duplicate/concurrent decisions, rollback and domain changes.
- [x] Local next-api slim image rebuild/restart and real Auth/Kong transfer acceptance; all 12 services healthy. Evidence and remaining release gates recorded in DATABASE_PROGRESS.md.

## Handoff refresh - 29 November 2026
- [x] Compared implementation changes since425c6fd and refreshed OpenAPI YAML, live Swagger examples/descriptions, Postman and consumer guide for the domain school lock and school_change flow.
- [x] Local schema/artifact/example validation, API lint/typecheck/coverage/build/standalone smoke and all three sequential Go build/vet/test gates passed. See DATABASE_PROGRESS.md for exact results and skipped integration checks.
- [x] Sibling contracts preserved; no migrations, dependencies, environment keys or running services changed. Production and load/recovery release gates remain separate.


## Admin runtime settings verification - 6 December 2026

- [x] Typed registry, administrator settings routes, immutable audit, durable NATS invalidation and bounded snapshots.
- [x] Runtime policy applied in Next, SQL and both Go workers. Audited term and offering corrections complete the requested catalogue list.
- [x] Official Auth schema and forward migration replay, restricted API integration, real Redis/NATS and MinIO tests, production Next build and all Go gates.
- [ ] Rebuilt Compose acceptance and representative performance/recovery checks.

## Content checks

- [x] services/content-check-worker/Dockerfile and worker, screening, model-fetching, dependency and test contracts.
- [x] supabase/migrations/20261206000200_add_content_checks.sql and supabase/tests/content_checks.sql.
- [x] Reviewer response schema, asynchronous handoff, scoped Compose configuration and offline inference CI.

## Azure AKS

- [x] Kustomize base, AKS and local overlays, deployment runbook and protected release workflow.
- [x] Forward migration for the Supabase PostgreSQL signup hook, with private HTTP route isolation preserved.
- [x] Nightly database backup job, private Blob retention, failure alert setup and quarterly recovery runbook.
- [x] Local Compose database restore with per-table counts, reference checks, rollback and TLS hostname rejection.
- [ ] First AKS deployment, live certificate and hosted Auth checks, Blob upload and first hosted recovery rehearsal.
