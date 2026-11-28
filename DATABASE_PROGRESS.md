# NustVerse  -  database development progress

## Current checkpoint
- Submitted baseline: Web Engineering SRS v1.0 (4 October 2026); Cloud Computing proposal (19 October 2026).
- Owner: Hanzila Nawaz (team lead, database; possible backend contributions).
- Repository discovery completed. Original tracked files were README.md and an empty docs/requirements/SRS.md; no application code or tooling existed.
- Approved: local Supabase/PostgreSQL, Supabase CLI SQL migrations, and the academic catalogue implementation. ORM and later feature schemas remain undecided.

## Milestones
- [x] Read-only repository discovery and requirements traceability
- [x] Repository preparation and initial local configuration
- [x] Local database services verified healthy
- [x] Block non-loopback access to local ports using an active Windows firewall rule
- [x] Academic catalogue relationships and design reviewed in conversation
- [x] Academic catalogue migration written and isolated integration checks passed
- [x] Apply academic catalogue migration to main local Supabase; history and all 12 tables verified
- [ ] Approve remaining feature schemas and authorization model
- [x] Local database environment and catalogue/profile/role migrations
- [x] Resource, file check, moderation and report schema applied locally
- [x] Search, interactions, notification and audit schema applied locally
- [ ] Backend integration, security, concurrency and performance tests
- [ ] Deployment migrations, backup/restore verification and documentation

## Decisions
Submitted architecture and approved refinements are recorded in PROJECT_CONTEXT.md. Hanzila owns the database; Ali has not created a competing database. Academic catalogue implementation is approved. Programme-course links have no recommended semester. Offerings use course + term + instructor, without taught-batch links. Resource types are dynamically managed records; resource/file workflow tables remain a later milestone.

## Latest implementation evidence
- Last verified: 25 November 2026.
- Branch: feat/local-database-setup, based on ecd93cf. No commits or pushes performed.
- Added .gitignore, package.json/package-lock.json with exact Supabase CLI 3.4.0, supabase/config.jsonc, and docs/database/local-development.md. Updated README.md, requirements index, project context, and this progress file. Original Word documents preserved.
- Docker Desktop started; engine 29.4.1 reports Linux containers. Node.js 24.15.0 and npm 11.12.1 available. npm installation completed and reported zero vulnerabilities.
- Local project: nustverse. Downloads finished; PostgreSQL 17.12 responds to a SQL version query and Studio returns HTTP 200 at http://127.0.0.1:54323. Docker reports database, Auth, Studio, metadata, gateway, and email inbox healthy; REST is running.
- Local access workaround complete: Docker still publishes on all interfaces, but enabled Windows firewall rule NustVerse-Local-Supabase-Block-Remote blocks inbound TCP 54321-54324 from non-loopback IPv4/IPv6 addresses on every profile. Active rule, port/address filters, and enabled firewall profiles verified. Loopback Studio access returns HTTP 200. No second-device network test performed. Reproducible administrator script: scripts/protect-local-database.ps1.
- Optional Supabase Storage, Realtime, Edge Functions, and Analytics disabled for this phase; seed loading disabled pending synthetic fixtures. This does not change the submitted object-storage plan.
- Auth currently uses generated development defaults. The schema has roles, closed grants and RLS plus an allowed-domain helper. Signup enforcement and backend authorization integration remain pending.
- Git ignore checks passed for .env files, node_modules, temporary state, logs, and signing keys. git diff --check passed with a Windows line-ending notice.
- Migration: supabase/migrations/20261125000100_create_academic_catalogue.sql. Creates campuses, schools, programmes, courses, programme_courses, course_aliases, instructors, instructor_schools, terms, course_offerings, allowed_email_domains, resource_types.
- Added supabase/tests/academic_catalogue.sql, scripts/test-catalogue.mjs, npm command db:test:catalogue, and docs/database/academic-catalogue.md.
- Verified migration application to fresh isolated PostgreSQL 17.12 and synthetic integration checks twice (manual execution, then reusable command). Checks passed for shared courses, normalized duplicates, known/unknown offering duplicates, namesake instructors, foreign keys, invalid data/domains, type deactivation, RLS and denied application access. Fixtures rolled back; disposable containers removed.
- All 12 tables have RLS enabled and privileges revoked from PUBLIC/anon/authenticated/service_role pending the backend access model. These are closed tables, not complete RBAC.
- Migration 20261125000100 successfully applied using Supabase migration up to local 127.0.0.1:54322. Verified supabase_migrations.schema_migrations entry and all 12 public tables. No hosted changes, real data, ORM selection, commits, or pushes. No full API, concurrent-load, or performance tests performed.

## Application schema checkpoint
- Hanzila authorized the remaining database groups in sequence with concise milestone notes and focused checks.
- Group 1 applied locally: 20261125000200_create_users_and_roles.sql. Added profiles linked to auth.users, roles/default Student assignment, user_roles, programme/batch moderator scopes, batch-change requests, platform settings, privacy-aware profile directory and computed year tags.
- Defaults recorded: academic year rolls over in September; fifth-year programmes use "Year 4" before final-year Senior; upload timezone Asia/Karachi. Programme determines school/campus without duplicate profile fields. Application grants remain closed pending backend integration.
- Group 2 applied locally: 20261125000300_create_resource_uploads.sql. Added drafts, revisions, file metadata, tags, upload sessions and quotas, check jobs, and duplicate claims. Application succeeded before interruption. Focused business-flow checks remain pending.
- Group 3 applied locally: 20261125000400_create_moderation.sql. Added scoped reviews, escalation deadline, two-stage catalogue requests and append-only audit records. Programme membership controls queue eligibility. Batch scopes are recorded but do not filter individual uploads.
- Group 4 applied locally: 20261125000500_create_student_interactions.sql. Added bookmarks, helpful votes, distinct reports, automatic hide and clean-file download records. Migration succeeded. Focused flow checks pending.
- Group 5 applied locally: 20261125000600_create_notifications.sql. Added follows, preferences, inbox, email delivery records and workflow events saved in the same transaction as state changes and check jobs. External consumers are pending.
- Group 6 applied locally: 20261125000700_create_search.sql. Added published resource documents, weighted full-text and trigram search, filters, ranking, pagination, and optional no-result records.
- Follow-up migration 20261125000800_complete_workflow_helpers.sql applied locally. Adds replacement submission, administrator batch review, allowed-domain lookup, and search suggestions.
- Focused local SQL check passed in supabase/tests/resource_workflow.sql. Verified idempotent link submission, denial of unauthorized moderation, scoped publication, normalized course-code search, alias refresh, replacement, automatic hiding after three distinct reports, removal from search, event/audit records, and closed table grants. Synthetic records rolled back. Live Auth, file scanner, notification delivery, concurrency and load were not tested.

## Next action
The approved contribution and support changes are applied locally:

- Step 1, 20261125000900: renamed the batch request table to support_requests in place. Batch correction is one category and retains admin approval after a student's self-correction.
- Step 2, 20261125001000: owner-only title, description and tag edits. File or link replacement retains the existing revision workflow.
- Steps 3–4, 20261125001100: typed course, instructor, term and resource-type requests link to the draft. Catalogue reviews save the reviewer, timestamp and reason on the request and in the audit log. Declines require a reason. New entries follow moderator review then administrator approval.
- Step 5: the expanded resource_workflow.sql exposed an ambiguous support review reason. Fixed it in forward migration 20261125001200. Rerun passed for support, owner edits, reasoned declines and audits, plus the previous submission, replacement, search and report flow. Fixtures rolled back. Legacy request row preservation relies on the in-place rename. Backend and form integration remain pending.

Inspect the local public schema in Studio at http://127.0.0.1:54323/project/default/editor. Review backend grants and the trust model with Hanzila and Ali before wiring the Auth, API and worker flows. See docs/database/application-schema.md for file purposes, decisions and integration boundaries. Hosted setup, commits, pushes, and destructive operations require separate approval.

## Local verification and deployment handoff

- `npm.cmd run db:test` passed a clean replay of all 12 migrations through 20261125001200 using PostgreSQL 17.12 and the local GoTrue image in a disposable Docker namespace. The main development database was untouched.
- Passed catalogue and resource workflows, preserved synthetic pending and approved batch requests and their historical audit ID through the rename, and verified concurrent same-key submission, duplicate hash arbitration and three-reporter hiding. The disposable database was removed.
- Added docs/database/hosted-deployment.md for hosted verification, release gates, recovery, and GitHub handoff.
- Hanzila applied all 12 migrations to the team Supabase project and confirmed the hosted checks: 42 public tables, support_requests present, batch_change_requests absent, and the resources SELECT and profiles UPDATE samples denied for anon, authenticated and service_role.
- GitHub read-only check: default and only remote branch is main at ecd93cf, with README.md and the requirements index tracked. Local branch feat/local-database-setup is ready for diff review and approved staging. No Git staging, commits or pushes performed in this review.
- Live Auth, API authorization, pending catalogue choice enforcement, object storage, workers, load testing and restore rehearsal remain application or production release gates.

## Update template (replace with concise current evidence at each milestone)
- Date / task / branch:
- Completed and verified:
- Decisions and rationale:
- Files / migrations changed:
- Tests run and results (or not run):
- Open issues / blockers:
- Next action:

## Earlier blueprint consistency checkpoint - 28 November 2026 (superseded architecture)
- Task/branch: Markdown-only reconciliation on `docs/reconcile-blueprints`; explicitly authorized commit, no push.
- Consolidated workers into `services/file-check-worker` and `services/notification-worker`, where the module blueprints already lived. Merged detailed consumers, scanners/extraction, repositories, SMTP and digest contracts; removed duplicate worker trees and fixed references, workspace, build and scaler names.
- Aligned six Go module paths/Go 1.24, API ports 8081/8082/8083, worker probes 8080, typed shared config and env examples. Added missing CORS dependency declarations and callback/health route blueprints. No executable files or dependencies were installed.
- Resolved stale gateway paths and overlapping route ownership, documented safe offline Kong configuration rendering, and retained obsolete/misplaced Markdown as explicit references instead of competing code targets. Removed duplicate frontend routes and conflicting package declarations.
- Preserved migration-defined tables, columns, helpers, outbox topics and event payloads. All 12 migration files remain unchanged; no migration or database operation was needed.
- Verification passed: 3,780 local static assertions over 148 active blueprint targets, 97 API route/method contracts, 19 unique Next.js URLs, and 42 tables plus two views. Checks covered YAML, schema identifiers, module/workspace paths, duplicate exports/routes, gateway routing/JWT scope, ports, env coverage, local Markdown links and Markdown-only scope. `git diff --check` passed. All 12 unique pinned external Go dependency versions were verified through the permitted package registry without downloads/installations beyond small manifest metadata.
- Go build/vet/test and frontend npm build were not run: this phase has no executable Go modules, frontend package manifest or generated application code. No Docker jobs, remote database connections or remote service calls occurred; registry metadata was the only permitted external access.
- Open gates: project/SRS baseline describes a NestJS modular monolith while the supplied implementation blueprints describe Go services. Team confirmation is required before implementation. Restricted backend/worker grants and hosted asymmetric JWT verification at Kong remain separate release decisions; no approval was inferred here.
- Next action: review `blueprint/CONSISTENCY.md` and the refreshed checklist, confirm the architecture gate, then implement a bounded approved phase with its required build/test commands. SQL/Auth/storage/worker integration remains unverified by this documentation phase.

## Final architecture re-plan - 28 November 2026
- Task/branch: docs-only re-plan on docs/reconcile-blueprints; owner explicitly authorized this phase commit, no push.
- Decision: CLOSED the NestJS-versus-Go architecture gate. Final backend is Kong -> API-only Next.js in frontend/src/app/api/v1 -> Supabase PostgreSQL/Auth, Redis and private MinIO. Go is NATS background computation plus private probes/metrics. Older architecture checkpoints are historical.
- Built as blueprints: ENDPOINTS.md has 110 method/path contracts with guards, input/output DTOs, SRS IDs and job ownership; 102 sibling Next route specs, server domain/shared libs, configuration, environment/lockfile and test specs. No application code generated.
- Removed UI pages/layouts/components/styles/client hooks and reference mirrors. Deleted identity-catalogue, resource and moderation-search Go HTTP trees; moved their behavior to Next domain specs. Retained file-check-worker, notification-worker and services/pkg, with notification worker owning durable outbox relay. SQL search refresh triggers remain authoritative.
- Updated workspace, Compose/Docker/Kong/MinIO/NATS/Redis/scaling/env blueprints, CI lint/tests and coverage gates, AGENTS.md, PROJECT_CONTEXT.md, README.md, application-schema wording, CHECKLIST/CONSISTENCY/REVIEW. MNT1-3 now explicitly cover modular code, OpenAPI/Swagger and >=60% coverage for Next and each Go service separately.
- Schema: all 12 migrations through 20261125001200 are byte-for-byte unchanged; no SQL, grants or database operation. Exact 42 public table and two view references checked; helper signatures reviewed against migrations. Support/catalogue decisions, revisions, quota, scope, audit and outbox contracts preserved.
- Verification: 2,802 local static assertions passed for endpoint/route/domain/DTO parity, schema references, no UI/public Go HTTP targets, three Go modules, Markdown-only scope and unchanged migrations. Checklist parity passed for 203 sibling targets; local Markdown links resolved. All 66 functional requirement IDs mapped and all 61 explicit prior Go router-table operations retained; inline administrative routes reviewed separately. git diff --check passed. Detailed counts and acceptance boundaries are in blueprint/CONSISTENCY.md; selected npm versions/peer constraints verified from registry metadata only.
- Not run: Go build/vet/test/coverage, frontend npm build/lint/tests, Docker or database tests. This phase has no executable Go modules, frontend manifest or generated application source. No dependencies installed. No hosted/remote service connection; only npm package registry metadata requested.
- Open implementation gates: approved restricted runtime DB grants, local Auth domain hook/password/24h verification, Kong asymmetric signing/rotation, signed PUT finalization immutability/expiry proof, configurable search weights absent from migration 007, end-to-end concurrency/load/recovery and actual coverage. Signed PUT completion deliberately waits out URL expiry before pinning upload timestamps; no unsupported version columns added.
- Next action: implement a bounded API/worker phase from CHECKLIST, keeping the sibling.md contracts. Add any approved grants/configurability migration forward only, then run required sequential build/vet/lint/test/coverage gates locally. No implementation or rollout gate is marked complete here.

## Shared Go module implementation - 28 November 2026
- Task/branch: services/pkg and services/go.work on feat/shared-go-pkg; phase commit authorized, no push.
- Implemented config, pgx pool/transactions/error mapping, JetStream events/consumer, durable outbox relay, private MinIO storage, JSON logging and private health/readiness/Prometheus metrics, with synthetic unit/local integration tests and env example.
- Corrections: workspace lists pkg until worker manifests exist; pinned NATS SDK uses DoubleAck/Term; relay uses bounded detached completion while ordinary transactions honor cancellation. Storage checks immutable-key ETags and preserves clean copies on failures. Sibling contracts retained and updated.
- Verification passed: go build ./... && go vet ./... && go test ./... from services/pkg, with workspace enabled and GOWORK=off; uncached go test -race -count=1 -coverprofile run against disposable PostgreSQL 17.12 and NATS 2.10.29. All six packages passed, total coverage 90.2% (config 97.1%, db 92.5%, events 84.3%, logging 100%, storage 87.9%, telemetry 93.1%). Integration verified disjoint claims, partial/cancelled publish commit, restricted/denied/read-only writes, broker deduplication and durable redelivery. All phase containers removed; docker image prune -f completed. No hosted or other remote service access; dependency/image registries only.
- Migration identifiers: no changes to any migration. Local integration extracts only event_outbox table/index DDL from 20261125000600; synthetic fixture grants are disposable and do not approve runtime roles.
- Open boundaries: API/worker executables, approved runtime grants, complete migration/hash/report/job concurrency tests and real MinIO permission integration remain later phases. No frontend package.json exists, so npm build is outside this shared-module phase.
- Next action: implement a bounded worker/API phase from the retained contracts; add its workspace entry when the module exists. This phase is ready for teammate review; no push or merge authorized.

## Go workers implementation - 29 November 2026
- Task/branch: implement both remaining Go workers from sibling contracts on feat/go-workers; phase commit authorized, no push.
- Built: NATS file-check pipeline with ClamAV INSTREAM, bounded signature/archive/hash/text checks, same-course title flags, clean promotion, leases, retries and crash recovery. Notification worker owns outbox relay, status inbox fanout, escaped SMTP mail, opt-outs, current-state/revision checks, stable Message-ID, email retries and daily digests. Private probes/metrics, shutdown, slim nonroot Dockerfiles, env template and sequential CI/test scripts are implemented.
- Corrections recorded in sibling contracts: reject resource before duplicate SHA/AV updates to release trigger-managed claims; fence attempts and require live leases; single-message intake and just-in-time email claims prevent prefetched lease expiry; expired final email attempts terminate; event-time reasons and fresh recipient/visibility checks prevent stale disclosure. SMTP remains at least once.
- Schema: no migration or grants changed; all 12 through 20261125001200 retained. Tests use synthetic fixtures in fresh disposable loopback PostgreSQL/NATS containers, never existing Supabase or hosted services. Minimal Auth fixture columns exercise joins without claiming live Auth integration.
- Verification passed: sequential GOWORK=off go mod verify, go build ./..., go vet ./..., go test ./..., gofmt and uncached race/coverage gates for all three modules. Unit coverage: pkg 85.0%, file-check-worker 80.0%, notification-worker 78.5%. Tagged full-migration/NATS integration plus unit coverage: file-check-worker 81.9%, notification-worker 80.7%, with race detection. Confirmed disjoint claims, simultaneous SHA arbitration, duplicate rejection rollback, similarity flags, event/inbox deduplication, digest deduplication, opt-out and final-attempt recovery. All disposable containers removed. No hosted services contacted; registries only. docker image prune -f completed (0B reclaimed).
- Open release gates: approved restricted runtime DB roles/grants, actual ClamAV signatures and MinIO permissions, Next API implementation and full-stack concurrency/performance/recovery acceptance. No Docker image build or deployment has been requested; Dockerfiles remain unbuilt. Frontend package.json does not exist, so npm build is not applicable to this Go-only phase.
- Next action: teammate review of the committed worker phase, then approved runtime grants and local full-stack integration when the Next API exists. No push or merge authorized.

## Next API core implementation - 29 November 2026
- Task/branch: auth/identity and catalogue API core on feat/api-core; phase commit authorized, no push.
- Built: Node/Next API-only project and real npm lockfile; all shared libraries; 33 operations in 31 Node route files for Auth sessions/domain hook, own/public profiles, published uploader history, own support intake, catalogue reads/requests/two-stage reviews, health/readiness and OpenAPI/offline Swagger. Added env example, matching slim nonroot Dockerfiles, runbook, sequential CI and tests. Remaining resource/admin/search/moderation/notification domain methods/routes stay blueprinted without stubs.
- Decisions/corrections: pg preserves SQL ownership; fresh DB roles/suspension/scope checks, actor advisory/profile locks, active programme hierarchy, nullable profile patches, protected batch correction and privacy projections. Terms/offerings have no invented is_active column. Resolution rows must match active linked catalogue types. Standard Webhooks verifies raw payloads; direct-signup GoTrue policy remains a release gate. Default-denied private paths and authenticated Kong rate identity are explicit env/deployment contracts.
- Packaging fixes verified: explicit tracing root avoids parent tooling lockfile nesting; traced Swagger assets work without network. Static Next route params can be undefined and normalize to {}. Pinned Next app-route sender uses array Content-Type values that native compression rejects, so response configuration supplies JSON types before sending; standalone smoke proves native gzip and gzip;q=0. No manual compressed handler bodies or UI source.
- Schema/migrations: all 12 through 20261125001200 unchanged; no runtime grants or existing database modified. Disposable PostgreSQL 17.12 replays the complete history and uses synthetic nonowner api_fixture/api_denied roles plus fixture-only policies. Minimal Auth fixture is not live GoTrue integration.
- Frontend verification passed with Node 24.22.3: lint, strict typecheck, npm run test:coverage (187 passed; 6 integration tests explicitly skipped in this run), npm run build without service credentials and standalone health/all 33 OpenAPI operations/local Swagger/CSP/gzip/404/405/private-route smoke. All src/**/*.ts included except declarations. Coverage: statements 94.49%, branches 91.81%, functions 88.18%, lines 95.74%.
- Local integration passed separately: 6/6 PostgreSQL tests for closed/denied roles, forbidden Auth writes, profile creation/default Student role/privacy, concurrent batch correction, every catalogue query, owned draft request uniqueness, staged reviewer/admin boundaries, typed resolutions, audit reasons, rollback and suspended appeals. Disposable container removed. No live Redis/NATS/MinIO/GoTrue/Kong/full-stack acceptance claimed.
- Go verification passed sequentially for pkg, file-check-worker and notification-worker: module verification, gofmt, go build ./..., go vet ./..., go test ./... plus uncached race/coverage gates. Total coverage respectively 85.0%, 79.9%, 78.7%; no Go files changed.
- Dependency/delivery boundaries: compatible patched PostCSS and URI-decoder overrides removed high-severity audit findings. Two moderate transitive MinIO stream-json parser advisories remain, in the unused notification parser; no incompatible SDK downgrade. Docker base image manifest verified and Dockerfiles match, but API images were not built/deployed. Only package/image registries contacted externally. No hosted service, real email/data, push or merge.
- Next action: teammate review of this phase; approve restricted runtime grants, configure/verify local Auth and Kong/private ingress/key rotation, then implement the remaining bounded API phases and actual storage upload finalization/permissions/full-stack load/recovery.

## Remaining API features implementation - 29 November 2026
- Task/branch: remaining 77 operations on feat/api-features; phase commit authorized, no push.
- Built: all 110 operations in 102 Node route files, matching strict wire schemas, Edge inventory and OpenAPI. Added contribution drafts/revisions/quota/upload completion/downloads, bookmarks/helpful/reports, scoped moderation/escalation/history, SQL search/filtering/suggestions, inbox/preferences/follows, and catalogue/account/support/audit/statistics administration. Retained sibling contracts, extended env/runbook/CI and local test runners.
- Upload correction: expiry cannot stop an already started PUT. Completion waits expiry plus one second, validates source size/LastModified, conditionally copies its ETag to a server-only quarantine key and updates existing file metadata. Original and pinned UUID keys allow retry cleanup. One database timestamp defines each upload/download creation and expiry. Live MinIO demonstrated an in-flight source overwrite after pinning without changing checked bytes; expired replay, stale ETag, altered MIME and anonymous reads were denied.
- Authorization/concurrency: fresh actor checks and resource-first lineage locks; unresolved catalogue choices block submission. Existing SQL helpers own quota/idempotency/state/outbox. Admin writes serialize before actor/target locks to preserve one active administrator. Support review locks requester before request, and invalidation follows commit. Audit projections and inbox payloads omit private diagnostics/hidden titles. Direct deferred-FK deletion preserves audit/outbox without invalid intermediate states.
- Blueprint corrections: admin owns administrative support methods; no clearing current_revision_id on hidden removal; the durable notification worker owns outbox relay, so committed HTTP writes never wait for NATS. Search probes the next page in the same repeatable-read snapshot and retains SQL ranking constants until approved schema work.
- Schema: all 12 migrations through 20261125001200 are unchanged; no migration, runtime grants, existing database or hosted service operation. PostgreSQL fixtures use an explicitly nonowner synthetic role and minimal Auth projection; MinIO proof uses its own empty root fixture, not production IAM.
- Frontend verification passed on Node 24.22.3: lint, strict typecheck, npm run build, and standalone health/all 110 OpenAPI operations/offline Swagger/CSP/gzip/404/405/private-route smoke. Ordinary Vitest: 358 passed, 20 opt-in integration tests skipped; statements 77.70%, branches 66.28%, functions 74.02%, lines 82.84%, all >=60%.
- Combined unit/PostgreSQL verification passed: 377 tests, one separate MinIO test skipped; statements 93.53%, branches 89.26%, functions 88.04%, lines 94.38%. Nineteen SQL tests replay all migrations and cover every feature method, concurrent submissions/admin suspension, escalation, exact 20-row pagination, replacements/quota rollback, distinct-report hiding, notification privacy and audited deletion. Separate live MinIO test passed. All disposable containers removed.
- Go verification passed sequentially with GOWORK=off: go build ./... && go vet ./... && go test ./... for pkg, file-check-worker and notification-worker. No Go source changed. No API Docker image build/deployment; docker image prune -f completed, with no volume pruning.
- Open release gates: approved restricted runtime DB grants, actual GoTrue/Kong configuration/key rotation/private ingress, production storage IAM and quarantine lifecycle for abandoned/late PUT source objects, configurable search weights, full-stack performance/recovery, and the previously recorded MinIO parser advisory. No load/recovery/live Auth acceptance is claimed.
- Next action: teammate review of the phase commit, then approved runtime grants and local full-stack release acceptance. No push or merge.
